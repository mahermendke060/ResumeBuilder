import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/db/prisma";
import { requireUserId } from "@/lib/auth/session";
import {
  extractResumeText,
  ResumeExtractError,
  PDF_MIME,
  DOCX_MIME,
} from "@/lib/resume/extractText";

export const runtime = "nodejs";          // pdf-parse + mammoth need Node, not edge
export const dynamic = "force-dynamic";

const MAX_MB = Number(process.env.MAX_RESUME_MB ?? 5);
const MAX_BYTES = MAX_MB * 1024 * 1024;
const ALLOWED = new Set([PDF_MIME, DOCX_MIME]);
const UPLOAD_ROOT = path.resolve(process.cwd(), "uploads");

export async function POST(req: Request) {
  let userId: string;
  try {
    userId = await requireUserId();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart/form-data" }, { status: 400 });
  }

  const file = form.get("file");
  const setPrimary = form.get("primary") === "true";

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Missing 'file' field" }, { status: 400 });
  }
  if (!ALLOWED.has(file.type)) {
    return NextResponse.json(
      { error: `Unsupported type. Upload PDF or DOCX.` },
      { status: 415 },
    );
  }
  if (file.size === 0) {
    return NextResponse.json({ error: "File is empty" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: `File too large. Max ${MAX_MB}MB.` },
      { status: 413 },
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());

  // Extract text first — fail before we write anything to disk.
  let extracted;
  try {
    extracted = await extractResumeText({ buffer, mimeType: file.type });
  } catch (err) {
    if (err instanceof ResumeExtractError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    return NextResponse.json({ error: "Failed to read file" }, { status: 500 });
  }

  // Persist to local disk: ./uploads/{userId}/{uuid}-{safeName}
  const safeName = sanitizeFileName(file.name);
  const storedName = `${randomUUID()}-${safeName}`;
  const userDir = path.join(UPLOAD_ROOT, userId);
  const fullPath = path.join(userDir, storedName);
  const relativePath = path.relative(process.cwd(), fullPath);

  try {
    await mkdir(userDir, { recursive: true });
    await writeFile(fullPath, buffer);
  } catch {
    return NextResponse.json({ error: "Failed to store file" }, { status: 500 });
  }

  // If marking primary, demote existing primaries first (single transaction).
  const resume = await prisma.$transaction(async (tx) => {
    if (setPrimary) {
      await tx.resume.updateMany({
        where: { userId, isPrimary: true },
        data: { isPrimary: false },
      });
    }
    return tx.resume.create({
      data: {
        userId,
        fileName: file.name,
        mimeType: file.type,
        fileSize: file.size,
        storagePath: relativePath,
        rawText: extracted.text,
        isPrimary: setPrimary,
      },
      select: { id: true, fileName: true, fileSize: true, isPrimary: true, createdAt: true },
    });
  });

  return NextResponse.json(
    {
      resume,
      extraction: {
        charCount: extracted.charCount,
        pageCount: extracted.pageCount,
        warnings: extracted.warnings,
      },
    },
    { status: 201 },
  );
}

// ─── Helpers ─────────────────────────────────────────────────

function sanitizeFileName(name: string): string {
  return name
    .replace(/[\\/]/g, "_")
    .replace(/[^A-Za-z0-9._-]/g, "_")
    .slice(0, 120) || "resume";
}
