import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireUserId } from "@/lib/auth/session";
import {
  calculateMatchScoreWithOllama,
  generateKeywordGapWithOllama,
  OllamaError,
} from "@/lib/ai/ollamaService";
import { resumeJobSimilarity } from "@/lib/ai/embeddings";
import { computeFinalScore, buildJobAnalysisRow } from "@/lib/ai/scoring";
import { ParsedResumeSchema, ParsedJobSchema } from "@/lib/ai/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Lower-level rescore endpoint. Assumes both resume and JD are already parsed.
// Each call produces a NEW JobAnalysis row so users can compare runs across
// resume versions or after editing their parsed profile.

const BodySchema = z.object({
  jobId:    z.string().min(1),
  resumeId: z.string().min(1).optional(),       // defaults to user's primary resume
});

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

  // ─── Load both sides; require parsed data ──────────────────
  const [job, resume] = await Promise.all([
    prisma.job.findFirst({
      where: { id: body.data.jobId, userId },
      select: { id: true, parsed: { select: { data: true } } },
    }),
    body.data.resumeId
      ? prisma.resume.findFirst({
          where: { id: body.data.resumeId, userId },
          select: { id: true, parsed: { select: { data: true } } },
        })
      : prisma.resume.findFirst({
          where: { userId, isPrimary: true },
          select: { id: true, parsed: { select: { data: true } } },
        }),
  ]);

  if (!job)    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  if (!resume) return NextResponse.json({ error: "Resume not found" }, { status: 404 });

  if (!job.parsed?.data) {
    return NextResponse.json(
      { error: "Job is not parsed. Run /api/jobs/parse or /api/jobs/analyze first." },
      { status: 409 },
    );
  }
  if (!resume.parsed?.data) {
    return NextResponse.json(
      { error: "Resume is not parsed. Run /api/resume/parse first." },
      { status: 409 },
    );
  }

  const parsedResume = ParsedResumeSchema.safeParse(resume.parsed.data);
  if (!parsedResume.success) {
    return NextResponse.json({ error: "Stored parsed resume is invalid" }, { status: 500 });
  }
  const parsedJob = ParsedJobSchema.safeParse(job.parsed.data);
  if (!parsedJob.success) {
    return NextResponse.json({ error: "Stored parsed job is invalid" }, { status: 500 });
  }

  // ─── Score + gap + cosine in parallel ──────────────────────
  const [signalsRes, gapRes, cosineRes] = await Promise.allSettled([
    calculateMatchScoreWithOllama({ parsedResume: parsedResume.data, parsedJob: parsedJob.data }),
    generateKeywordGapWithOllama   ({ parsedResume: parsedResume.data, parsedJob: parsedJob.data }),
    resumeJobSimilarity({ resumeId: resume.id, jobId: job.id }),
  ]);

  if (signalsRes.status === "rejected") return ollamaErrorResponse(signalsRes.reason, "Match scoring failed");
  if (gapRes.status     === "rejected") return ollamaErrorResponse(gapRes.reason,     "Keyword gap analysis failed");

  const cosine = cosineRes.status === "fulfilled" ? cosineRes.value : undefined;

  const finalScore = computeFinalScore({
    signals: signalsRes.value,
    semanticCosine: cosine,
  });

  const row = buildJobAnalysisRow({
    jobId: job.id,
    resumeId: resume.id,
    finalScore,
    signals: signalsRes.value,
    gap: gapRes.value,
  });

  const analysis = await prisma.jobAnalysis.create({
    data: row,
    select: {
      id: true,
      jobId: true,
      resumeId: true,
      overallScore: true,
      requiredSkillsScore: true,
      keywordScore: true,
      experienceScore: true,
      roleAlignmentScore: true,
      semanticScore: true,
      educationScore: true,
      locationScore: true,
      matchedKeywords: true,
      missingKeywords: true,
      importantMissing: true,
      toolsMissing: true,
      learningGaps: true,
      suggestions: true,
      details: true,
      createdAt: true,
    },
  });

  return NextResponse.json({
    analysis,
    semanticCosine: cosine,
  }, { status: 201 });
}

// Optional: GET latest analysis for a (jobId, resumeId) pair — used by the match page.
export async function GET(req: Request) {
  let userId: string;
  try {
    userId = await requireUserId();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const jobId    = searchParams.get("jobId");
  const resumeId = searchParams.get("resumeId");
  if (!jobId) return NextResponse.json({ error: "jobId required" }, { status: 400 });

  // Confirm ownership of the job before exposing the analysis row.
  const owns = await prisma.job.findFirst({
    where: { id: jobId, userId },
    select: { id: true },
  });
  if (!owns) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  const analysis = await prisma.jobAnalysis.findFirst({
    where: { jobId, ...(resumeId ? { resumeId } : {}) },
    orderBy: { createdAt: "desc" },
  });
  if (!analysis) return NextResponse.json({ analysis: null });
  return NextResponse.json({ analysis });
}

// ─── Helpers ─────────────────────────────────────────────────

async function safeJson(req: Request): Promise<unknown> {
  try { return await req.json(); } catch { return {}; }
}

function ollamaErrorResponse(err: unknown, msg: string) {
  if (err instanceof OllamaError) {
    return NextResponse.json({ error: msg, detail: err.message }, { status: 502 });
  }
  return NextResponse.json(
    { error: msg, detail: err instanceof Error ? err.message : String(err) },
    { status: 500 },
  );
}
