 import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireUserId } from "@/lib/auth/session";
import { parseResumeWithOllama, OllamaError } from "@/lib/ai/ollamaService";
import { embedAndStoreResume } from "@/lib/ai/embeddings";

export const maxDuration = 600; 
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  resumeId: z.string().min(1),
});

const MAIN_MODEL = process.env.OLLAMA_MAIN_MODEL ?? "phi3:mini";

export async function POST(req: Request) {
  let userId: string;
  try {
    userId = await requireUserId();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = BodySchema.safeParse(await safeJson(req));
  if (!body.success) {
    return NextResponse.json({ error: "Invalid body", issues: body.error.issues }, { status: 400 });
  }

  const resume = await prisma.resume.findFirst({
    where: { id: body.data.resumeId, userId },
    select: { id: true, rawText: true },
  });
  if (!resume) return NextResponse.json({ error: "Resume not found" }, { status: 404 });
  if (!resume.rawText?.trim()) {
    return NextResponse.json({ error: "Resume has no extracted text" }, { status: 400 });
  }

  // 1. LLM parse — returns Zod-validated ParsedResume.
  let parsed;
  try {
    parsed = await parseResumeWithOllama(resume.rawText);
  } catch (err) {
    return ollamaErrorResponse(err);
  }

  // 2. Persist parsed profile (upsert — one per resume).
  const profile = await prisma.parsedResumeProfile.upsert({
    where: { resumeId: resume.id },
    update: {
      data: parsed,
      modelUsed: MAIN_MODEL,
      approvedByUser: false,        // re-parsing requires re-approval
    },
    create: {
      resumeId: resume.id,
      data: parsed,
      modelUsed: MAIN_MODEL,
    },
    select: {
      id: true,
      data: true,
      approvedByUser: true,
      updatedAt: true,
    },
  });

  // 3. Embed in the background — don't block the response on it; log failures
  //    but return the parse result so the editor UI can render immediately.
  let embedWarning: string | undefined;
  try {
    await embedAndStoreResume({ userId, resumeId: resume.id, parsed });
  } catch (err) {
    embedWarning = err instanceof Error ? err.message : "Embedding failed";
  }

  return NextResponse.json({
    profile,
    modelUsed: MAIN_MODEL,
    embedWarning,
  });
}

// ─── Helpers ─────────────────────────────────────────────────

async function safeJson(req: Request): Promise<unknown> {
  try { return await req.json(); } catch { return {}; }
}

function ollamaErrorResponse(err: unknown) {
  if (err instanceof OllamaError) {
    return NextResponse.json(
      { error: "Resume parsing failed", detail: err.message },
      { status: 502 },
    );
  }
  return NextResponse.json({ error: "Unexpected error parsing resume" }, { status: 500 });
}