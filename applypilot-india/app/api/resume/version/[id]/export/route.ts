import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireUserId } from "@/lib/auth/session";
import { TailoredResumeSchema } from "@/lib/ai/schemas";
import { generateResumeDocx } from "@/lib/resume/generateDocx";
import { generateResumePdf } from "@/lib/resume/generatePdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteCtx {
  params: Promise<{ id: string }>;
}

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const PDF_MIME  = "application/pdf";

export async function GET(req: Request, ctx: RouteCtx) {
  let userId: string;
  try {
    userId = await requireUserId();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await ctx.params;
  const format = (new URL(req.url).searchParams.get("format") ?? "pdf").toLowerCase();
  if (format !== "pdf" && format !== "docx") {
    return NextResponse.json({ error: "format must be 'pdf' or 'docx'" }, { status: 400 });
  }

  const version = await prisma.resumeVersion.findFirst({
    where: { id, userId },
    select: { id: true, label: true, content: true, approvedByUser: true },
  });
  if (!version) return NextResponse.json({ error: "Resume version not found" }, { status: 404 });
  if (!version.approvedByUser) {
    return NextResponse.json({ error: "Approve the resume before exporting." }, { status: 409 });
  }

  const parsed = TailoredResumeSchema.safeParse(version.content);
  if (!parsed.success) {
    return NextResponse.json({ error: "Stored content is invalid." }, { status: 500 });
  }

  const baseName = sanitizeFilename(version.label) || "resume";

  if (format === "docx") {
    const buf = await generateResumeDocx(parsed.data);
    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type":        DOCX_MIME,
        "Content-Disposition": `attachment; filename="${baseName}.docx"`,
        "Cache-Control":       "no-store",
      },
    });
  }

  const bytes = await generateResumePdf(parsed.data);
  return new NextResponse(bytes, {
    status: 200,
    headers: {
      "Content-Type":        PDF_MIME,
      "Content-Disposition": `attachment; filename="${baseName}.pdf"`,
      "Cache-Control":       "no-store",
    },
  });
}

function sanitizeFilename(s: string): string {
  return s.replace(/[^A-Za-z0-9._\- ]/g, "").replace(/\s+/g, "_").slice(0, 80);
}
