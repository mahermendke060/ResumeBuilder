import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireUserId } from "@/lib/auth/session";
import { ParsedResumeSchema, ParsedJobSchema } from "@/lib/ai/schemas";
import {
  generateKeywordGapWithOllama,
  generateTailoredResumeWithOllama,
} from "@/lib/ai/ollamaService";

export const runtime     = "nodejs";
export const maxDuration = 300;

export async function POST(req: Request) {
  let userId: string;
  try { userId = await requireUserId(); }
  catch { return NextResponse.json({ error: "Unauthorized" }, { status: 401 }); }

  const { jobId } = await req.json().catch(() => ({}));
  if (!jobId) return NextResponse.json({ error: "jobId required" }, { status: 400 });

  const [job, resume] = await Promise.all([
    prisma.job.findFirst({
      where: { id: jobId, userId },
      select: { id: true, company: true, title: true, parsed: { select: { data: true } } },
    }),
    prisma.resume.findFirst({
      where: { userId, isPrimary: true },
      select: { id: true, parsed: { select: { data: true } } },
    }),
  ]);

  if (!job?.parsed?.data)    return NextResponse.json({ error: "Job not parsed yet. Go to the job page and click Parse JD first." }, { status: 409 });
  if (!resume?.parsed?.data) return NextResponse.json({ error: "Resume not parsed yet. Upload and parse your resume first." }, { status: 409 });

  const pResume = ParsedResumeSchema.safeParse(resume.parsed.data);
  const pJob    = ParsedJobSchema.safeParse(job.parsed.data);
  if (!pResume.success) return NextResponse.json({ error: "Stored resume data is invalid." }, { status: 500 });
  if (!pJob.success)    return NextResponse.json({ error: "Stored job data is invalid." },    { status: 500 });

  try {
    const gap      = await generateKeywordGapWithOllama({ parsedResume: pResume.data, parsedJob: pJob.data });
    const tailored = await generateTailoredResumeWithOllama({ parsedResume: pResume.data, parsedJob: pJob.data, keywordGap: gap });

    const version = await prisma.resumeVersion.create({
      data: {
        userId,
        resumeId:  resume.id,
        jobId:     job.id,
        label:     `Tailored for ${job.company} — ${job.title}`,
        content:   tailored,
        modelUsed: process.env.OLLAMA_MAIN_MODEL ?? "phi3:mini",
        approvedByUser: false,
      },
      select: { id: true },
    });

    return NextResponse.json({ versionId: version.id });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: `AI generation failed: ${msg}` }, { status: 502 });
  }
}
