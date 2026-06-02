import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireUserId } from "@/lib/auth/session";
import { rankJobsForUser, OllamaError } from "@/lib/ai/ollamaService";
import { nearestJobsForResume } from "@/lib/ai/embeddings";
import {
  ParsedResumeSchema,
  ParsedJobSchema,
  type ParsedResume,
  type ParsedJob,
} from "@/lib/ai/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Two-stage ranker:
// 1. pgvector cosine narrows the candidate pool to the top-K nearest jobs.
// 2. Fast-model LLM re-ranks those candidates with short reasons.
// Persists today's top results into DailyJobRecommendation (idempotent per day).

const BodySchema = z.object({
  candidatePoolSize: z.number().int().min(5).max(50).default(20),
  finalLimit:        z.number().int().min(1).max(20).default(10),
  resumeId:          z.string().min(1).optional(),     // defaults to primary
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
  const { candidatePoolSize, finalLimit } = body.data;

  // ─── Resolve resume + parsed profile ───────────────────────
  const resume = body.data.resumeId
    ? await prisma.resume.findFirst({
        where: { id: body.data.resumeId, userId },
        select: { id: true, parsed: { select: { data: true, approvedByUser: true } } },
      })
    : await prisma.resume.findFirst({
        where: { userId, isPrimary: true },
        select: { id: true, parsed: { select: { data: true, approvedByUser: true } } },
      });

  if (!resume) return NextResponse.json({ error: "No resume available" }, { status: 404 });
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

  // ─── Stage 1: cosine candidates from pgvector ──────────────
  let candidates: Array<{ jobId: string; similarity: number }>;
  try {
    candidates = await nearestJobsForResume({
      userId,
      resumeId: resume.id,
      limit: candidatePoolSize,
    });
  } catch (err) {
    return NextResponse.json(
      { error: "Embedding lookup failed", detail: errMsg(err) },
      { status: 500 },
    );
  }

  if (candidates.length === 0) {
    return NextResponse.json({
      forDate: startOfDayUtc(new Date()),
      recommendations: [],
      note: "No embedded jobs available yet. Add and parse some jobs first.",
    });
  }

  // ─── Hydrate parsed JDs for the candidate jobs ─────────────
  const candidateJobIds = candidates.map(c => c.jobId);
  const jobsWithParsed = await prisma.job.findMany({
    where: { id: { in: candidateJobIds }, userId, parsed: { isNot: null } },
    select: {
      id: true, company: true, title: true, location: true, jobUrl: true,
      parsed: { select: { data: true } },
    },
  });

  const cosineByJob = new Map(candidates.map(c => [c.jobId, c.similarity]));
  const jobsForLlm: Array<{ id: string; parsed: ParsedJob }> = [];
  const jobsById = new Map<string, typeof jobsWithParsed[number]>();
  for (const j of jobsWithParsed) {
    const p = ParsedJobSchema.safeParse(j.parsed?.data);
    if (!p.success) continue;
    jobsForLlm.push({ id: j.id, parsed: p.data });
    jobsById.set(j.id, j);
  }

  if (jobsForLlm.length === 0) {
    return NextResponse.json({
      forDate: startOfDayUtc(new Date()),
      recommendations: [],
      note: "No parsed candidate jobs available.",
    });
  }

  // ─── Stage 2: LLM re-rank (best-effort) ────────────────────
  let llmRanks: Map<string, { rankScore: number; reason: string }> | null = null;
  try {
    const ranked = await rankJobsForUser({
      parsedResume: parsedResume.data as ParsedResume,
      jobs: jobsForLlm,
    });
    llmRanks = new Map(
      ranked.rankings.map(r => [r.jobId, { rankScore: r.rankScore, reason: r.reason }]),
    );
  } catch (err) {
    if (!(err instanceof OllamaError)) {
      // Unexpected throw — surface but still produce cosine-only ranks below.
    }
    llmRanks = null;
  }

  // ─── Blend cosine + LLM scores ─────────────────────────────
  // If both available: 0.6 * llm + 0.4 * cosine. Otherwise fall back to whichever exists.
  const ranked = jobsForLlm
    .map(({ id }) => {
      const cos  = cosineByJob.get(id) ?? 0;
      const llm  = llmRanks?.get(id);
      const base = clamp01(cos);                 // pgvector cosine is in -1..1; clamp negatives.
      const score = llm
        ? clamp01(0.6 * clamp01(llm.rankScore) + 0.4 * base)
        : base;
      return {
        jobId: id,
        rankScore: score,
        reason: llm?.reason,
        job: jobsById.get(id)!,
      };
    })
    .sort((a, b) => b.rankScore - a.rankScore)
    .slice(0, finalLimit);

  // ─── Persist as DailyJobRecommendation (idempotent per day) ─
  const forDate = startOfDayUtc(new Date());
  await prisma.$transaction([
    prisma.dailyJobRecommendation.deleteMany({ where: { userId, forDate } }),
    prisma.dailyJobRecommendation.createMany({
      data: ranked.map(r => ({
        userId,
        jobId: r.jobId,
        forDate,
        rankScore: r.rankScore,
        reason: r.reason ?? null,
      })),
      skipDuplicates: true,
    }),
  ]);

  return NextResponse.json({
    forDate,
    candidatesConsidered: jobsForLlm.length,
    llmRerankUsed: llmRanks !== null,
    recommendations: ranked,
  }, { status: 201 });
}

// ─── Helpers ─────────────────────────────────────────────────

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

function startOfDayUtc(d: Date): Date {
  const x = new Date(d);
  x.setUTCHours(0, 0, 0, 0);
  return x;
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function safeJson(req: Request): Promise<unknown> {
  try { return await req.json(); } catch { return {}; }
}
