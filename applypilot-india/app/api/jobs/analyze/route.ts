import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireUserId } from "@/lib/auth/session";
import {
  parseJobDescriptionWithOllama,
  calculateMatchScoreWithOllama,
  generateKeywordGapWithOllama,
  OllamaError,
} from "@/lib/ai/ollamaService";
import { embedAndStoreJob, resumeJobSimilarity } from "@/lib/ai/embeddings";
import { computeFinalScore, buildJobAnalysisRow } from "@/lib/ai/scoring";
import {
  ParsedResumeSchema,
  ParsedJobSchema,
  type ParsedResume,
  type ParsedJob,
} from "@/lib/ai/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Orchestrator: ensures JD is parsed, scores it against a resume, persists JobAnalysis.

const BodySchema = z.object({
  jobId:    z.string().min(1),
  resumeId: z.string().min(1).optional(),       // defaults to user's primary resume
});

const MAIN_MODEL = process.env.OLLAMA_MAIN_MODEL ?? "qwen3:14b";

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

  // ─── Resolve job + resume ──────────────────────────────────
  const job = await prisma.job.findFirst({
    where: { id: body.data.jobId, userId },
    select: {
      id: true, company: true, title: true, rawDescription: true,
      parsed: { select: { data: true } },
    },
  });
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  const resume = await resolveResume(userId, body.data.resumeId);
  if (!resume) return NextResponse.json({ error: "No resume available" }, { status: 404 });
  if (!resume.parsed) {
    return NextResponse.json(
      { error: "Resume is not parsed yet. Run /api/resume/parse first." },
      { status: 409 },
    );
  }

  const parsedResume = ParsedResumeSchema.safeParse(resume.parsed.data);
  if (!parsedResume.success) {
    return NextResponse.json(
      { error: "Stored parsed resume is invalid", issues: parsedResume.error.issues },
      { status: 500 },
    );
  }

  // ─── Ensure JD is parsed (parse on demand, embed best-effort) ──
  let parsedJob: ParsedJob;
  let embedWarning: string | undefined;
  try {
    if (job.parsed?.data) {
      const cached = ParsedJobSchema.safeParse(job.parsed.data);
      if (!cached.success) throw new Error("Stored parsed job is invalid");
      parsedJob = cached.data;
    } else {
      parsedJob = await parseJobDescriptionWithOllama(job.rawDescription, {
        company: job.company,
        title:   job.title,
      });
      await prisma.parsedJobDescription.upsert({
        where: { jobId: job.id },
        update: { data: parsedJob, modelUsed: MAIN_MODEL },
        create: { jobId: job.id, data: parsedJob, modelUsed: MAIN_MODEL },
      });
      try {
        await embedAndStoreJob({ userId, jobId: job.id, parsed: parsedJob });
      } catch (err) {
        embedWarning = err instanceof Error ? err.message : "Job embedding failed";
      }
    }
  } catch (err) {
    return ollamaErrorResponse(err, "Failed to parse job description");
  }

  // ─── Run scoring signals + keyword gap in parallel ─────────
  const [signalsRes, gapRes, cosineRes] = await Promise.allSettled([
    calculateMatchScoreWithOllama({ parsedResume: parsedResume.data, parsedJob }),
    generateKeywordGapWithOllama   ({ parsedResume: parsedResume.data, parsedJob }),
    resumeJobSimilarity({ resumeId: resume.id, jobId: job.id }),
  ]);

  if (signalsRes.status === "rejected") return ollamaErrorResponse(signalsRes.reason, "Match scoring failed");
  if (gapRes.status     === "rejected") return ollamaErrorResponse(gapRes.reason,     "Keyword gap analysis failed");

  const cosine = cosineRes.status === "fulfilled" ? cosineRes.value : undefined;

  // ─── Compute final score deterministically ─────────────────
  const finalScore = computeFinalScore({
    signals: signalsRes.value,
    semanticCosine: cosine,
  });

  // ─── Persist JobAnalysis row ───────────────────────────────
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
    parsedJob,
    semanticCosine: cosine,
    embedWarning,
  }, { status: 201 });
}

// ─── Helpers ─────────────────────────────────────────────────

async function resolveResume(userId: string, explicitId?: string) {
  if (explicitId) {
    return prisma.resume.findFirst({
      where: { id: explicitId, userId },
      select: { id: true, parsed: { select: { data: true, approvedByUser: true } } },
    });
  }
  return prisma.resume.findFirst({
    where: { userId, isPrimary: true },
    select: { id: true, parsed: { select: { data: true, approvedByUser: true } } },
  });
}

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
