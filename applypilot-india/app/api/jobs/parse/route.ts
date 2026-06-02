import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireUserId } from "@/lib/auth/session";
import { parseJobDescriptionWithOllama, OllamaError } from "@/lib/ai/ollamaService";
import { embedAndStoreJob } from "@/lib/ai/embeddings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  jobId: z.string().min(1),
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

  const job = await prisma.job.findFirst({
    where: { id: body.data.jobId, userId },
    select: { id: true, company: true, title: true, rawDescription: true },
  });
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  if (!job.rawDescription?.trim()) {
    return NextResponse.json({ error: "Job has no description" }, { status: 400 });
  }

  let parsed;
  try {
    parsed = await parseJobDescriptionWithOllama(job.rawDescription, {
      company: job.company,
      title:   job.title,
    });
  } catch (err) {
    return ollamaErrorResponse(err);
  }

  const profile = await prisma.parsedJobDescription.upsert({
    where: { jobId: job.id },
    update: { data: parsed, modelUsed: MAIN_MODEL },
    create: { jobId: job.id, data: parsed, modelUsed: MAIN_MODEL },
    select: { id: true, data: true, updatedAt: true },
  });

  let embedWarning: string | undefined;
  try {
    await embedAndStoreJob({ userId, jobId: job.id, parsed });
  } catch (err) {
    embedWarning = err instanceof Error ? err.message : "Embedding failed";
  }

  return NextResponse.json({ profile, modelUsed: MAIN_MODEL, embedWarning });
}

// ─── Helpers ─────────────────────────────────────────────────

async function safeJson(req: Request): Promise<unknown> {
  try { return await req.json(); } catch { return {}; }
}

function ollamaErrorResponse(err: unknown) {
  if (err instanceof OllamaError) {
    return NextResponse.json(
      { error: "Job parsing failed", detail: err.message },
      { status: 502 },
    );
  }
  return NextResponse.json({ error: "Unexpected error parsing job" }, { status: 500 });
}
