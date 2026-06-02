import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireUserId } from "@/lib/auth/session";
import {
  generateCoverLetterWithOllama,
  OllamaError,
} from "@/lib/ai/ollamaService";
import { ParsedResumeSchema, ParsedJobSchema } from "@/lib/ai/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  jobId:    z.string().min(1),
  resumeId: z.string().min(1).optional(),
});

const FAST_MODEL = process.env.OLLAMA_FAST_MODEL ?? "qwen3:8b";

// Brief target: 250–300 words. Schema is wider (150–350) so we don't reject
// borderline outputs; instead we surface a soft warning when out of target.
const TARGET_MIN = 250;
const TARGET_MAX = 300;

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

  // ─── Load job + resume + candidate name ────────────────────
  const [job, resume, user] = await Promise.all([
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
    prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
  ]);

  if (!job)    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  if (!resume) return NextResponse.json({ error: "Resume not found" }, { status: 404 });
  if (!job.parsed?.data || !resume.parsed?.data) {
    return NextResponse.json(
      { error: "Both resume and job must be parsed first." },
      { status: 409 },
    );
  }

  const pResume = ParsedResumeSchema.safeParse(resume.parsed.data);
  const pJob    = ParsedJobSchema.safeParse(job.parsed.data);
  if (!pResume.success || !pJob.success) {
    return NextResponse.json({ error: "Stored parsed data is invalid" }, { status: 500 });
  }

  // ─── Generate ──────────────────────────────────────────────
  let result;
  try {
    result = await generateCoverLetterWithOllama({
      parsedResume:  pResume.data,
      parsedJob:     pJob.data,
      candidateName: pResume.data.contact.fullName ?? user?.name ?? undefined,
    });
  } catch (err) {
    return ollamaErrorResponse(err, "Cover letter generation failed");
  }

  // Recompute word count from body — don't trust the model's self-reported count.
  const trueWordCount = countWords(result.body);
  const warnings: string[] = [];
  if (trueWordCount < TARGET_MIN || trueWordCount > TARGET_MAX) {
    warnings.push(
      `Word count ${trueWordCount} is outside the target ${TARGET_MIN}–${TARGET_MAX}. You may want to regenerate.`,
    );
  }

  // ─── Persist (one cover letter per job, latest wins) ───────
  // We don't have a unique constraint on (userId, jobId) for cover letters in
  // the schema (multiple drafts allowed). Each call creates a new row.
  const cover = await prisma.coverLetter.create({
    data: {
      userId,
      jobId: job.id,
      body: result.body,
      wordCount: trueWordCount,
      modelUsed: FAST_MODEL,
      approvedByUser: false,
    },
    select: {
      id: true,
      body: true,
      wordCount: true,
      modelUsed: true,
      approvedByUser: true,
      createdAt: true,
    },
  });

  return NextResponse.json(
    { coverLetter: cover, warnings, modelUsed: FAST_MODEL },
    { status: 201 },
  );
}

// ─── Helpers ─────────────────────────────────────────────────

function countWords(s: string): number {
  return s.trim().split(/\s+/).filter(Boolean).length;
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
