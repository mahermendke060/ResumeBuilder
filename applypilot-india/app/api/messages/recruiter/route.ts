import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireUserId } from "@/lib/auth/session";
import {
  generateRecruiterMessageWithOllama,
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

  // ─── Load job, resume, candidate name ──────────────────────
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

  // ─── Generate the bundle ───────────────────────────────────
  let bundle;
  try {
    bundle = await generateRecruiterMessageWithOllama({
      parsedResume:  pResume.data,
      parsedJob:     pJob.data,
      candidateName: pResume.data.contact.fullName ?? user?.name ?? undefined,
    });
  } catch (err) {
    return ollamaErrorResponse(err, "Message generation failed");
  }

  // ─── Hard cap on LinkedIn connection (300 chars) ───────────
  if (bundle.linkedinConnection.body.length > 300) {
    bundle.linkedinConnection.body = bundle.linkedinConnection.body.slice(0, 297) + "...";
  }

  // ─── Persist all three as a transaction ────────────────────
  const created = await prisma.$transaction([
    prisma.generatedMessage.create({
      data: {
        userId, jobId: job.id, kind: "LINKEDIN_CONNECTION",
        body: bundle.linkedinConnection.body,
        charCount: bundle.linkedinConnection.body.length,
        modelUsed: FAST_MODEL,
      },
      select: { id: true, kind: true, body: true, charCount: true, approvedByUser: true, createdAt: true },
    }),
    prisma.generatedMessage.create({
      data: {
        userId, jobId: job.id, kind: "RECRUITER_DM",
        body: bundle.recruiterDm.body,
        charCount: bundle.recruiterDm.body.length,
        modelUsed: FAST_MODEL,
      },
      select: { id: true, kind: true, body: true, charCount: true, approvedByUser: true, createdAt: true },
    }),
    prisma.generatedMessage.create({
      data: {
        userId, jobId: job.id, kind: "EMAIL",
        subject: bundle.email.subject,
        body: bundle.email.body,
        charCount: bundle.email.body.length,
        modelUsed: FAST_MODEL,
      },
      select: { id: true, kind: true, subject: true, body: true, charCount: true, approvedByUser: true, createdAt: true },
    }),
  ]);

  const [linkedinConnection, recruiterDm, email] = created;
  return NextResponse.json(
    { messages: { linkedinConnection, recruiterDm, email }, modelUsed: FAST_MODEL },
    { status: 201 },
  );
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
