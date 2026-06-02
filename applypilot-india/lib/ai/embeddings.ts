import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import {
  generateResumeEmbedding,
  generateJobEmbedding,
} from "./ollamaService";
import type { ParsedResume, ParsedJob } from "./schemas";

// mxbai-embed-large -> 1024 dims.
export const EMBED_DIM = 1024;
const EMBED_MODEL = process.env.OLLAMA_EMBED_MODEL ?? "mxbai-embed-large";

type OwnerType = "RESUME" | "JOB" | "PROFILE";

// ─── pgvector serialization ──────────────────────────────────
// pgvector accepts a string literal like "[0.1,0.2,...]".

export function toPgVector(v: number[]): string {
  if (v.length !== EMBED_DIM) {
    throw new Error(`Expected ${EMBED_DIM}-dim vector, got ${v.length}`);
  }
  return `[${v.join(",")}]`;
}

export function fromPgVector(s: string): number[] {
  return s.replace(/^\[|\]$/g, "").split(",").map(Number);
}

// ─── Math helpers ────────────────────────────────────────────

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) throw new Error("Vector length mismatch");
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na  += a[i] * a[i];
    nb  += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom === 0 ? 0 : dot / denom;
}

/** Map cosine similarity (-1..1) to a 0..100 score, clamped at 0. */
export function cosineToScore(cos: number): number {
  return Math.round(Math.max(0, Math.min(1, cos)) * 100);
}

// ─── Persist embeddings (raw SQL — Prisma can't write vector type) ─

async function upsertEmbedding(args: {
  userId: string;
  ownerType: OwnerType;
  ownerId: string;
  vector: number[];
}): Promise<void> {
  const vec = toPgVector(args.vector);
  await prisma.$executeRaw`
    INSERT INTO "Embedding" ("id", "userId", "ownerType", "ownerId", "modelUsed", "vector", "createdAt")
    VALUES (gen_random_uuid()::text, ${args.userId}, ${args.ownerType}::"EmbeddingOwner", ${args.ownerId}, ${EMBED_MODEL}, ${vec}::vector, NOW())
    ON CONFLICT ("ownerType", "ownerId")
    DO UPDATE SET "vector" = EXCLUDED."vector", "modelUsed" = EXCLUDED."modelUsed";
  `;
}

async function getEmbeddingVector(ownerType: OwnerType, ownerId: string): Promise<number[] | null> {
  const rows = await prisma.$queryRaw<Array<{ vector: string }>>`
    SELECT "vector"::text AS "vector" FROM "Embedding"
    WHERE "ownerType" = ${ownerType}::"EmbeddingOwner" AND "ownerId" = ${ownerId}
    LIMIT 1;
  `;
  return rows[0] ? fromPgVector(rows[0].vector) : null;
}

// ─── Public: embed + store ───────────────────────────────────

export async function embedAndStoreResume(args: {
  userId: string;
  resumeId: string;
  parsed: ParsedResume;
}): Promise<number[]> {
  const vector = await generateResumeEmbedding(args.parsed);
  await upsertEmbedding({ userId: args.userId, ownerType: "RESUME", ownerId: args.resumeId, vector });
  return vector;
}

export async function embedAndStoreJob(args: {
  userId: string;
  jobId: string;
  parsed: ParsedJob;
}): Promise<number[]> {
  const vector = await generateJobEmbedding(args.parsed);
  await upsertEmbedding({ userId: args.userId, ownerType: "JOB", ownerId: args.jobId, vector });
  return vector;
}

// ─── Public: similarity ──────────────────────────────────────

export async function resumeJobSimilarity(args: {
  resumeId: string;
  jobId: string;
}): Promise<number> {
  // Single round-trip: compute cosine in pgvector.
  const rows = await prisma.$queryRaw<Array<{ similarity: number }>>`
    SELECT 1 - (r."vector" <=> j."vector") AS similarity
    FROM "Embedding" r, "Embedding" j
    WHERE r."ownerType" = 'RESUME' AND r."ownerId" = ${args.resumeId}
      AND j."ownerType" = 'JOB'    AND j."ownerId" = ${args.jobId}
    LIMIT 1;
  `;
  return rows[0]?.similarity ?? 0;
}

/** Top-N jobs nearest to a resume embedding (for daily recommendations). */
export async function nearestJobsForResume(args: {
  userId: string;
  resumeId: string;
  limit?: number;
}): Promise<Array<{ jobId: string; similarity: number }>> {
  const limit = args.limit ?? 20;
  const rows = await prisma.$queryRaw<Array<{ jobId: string; similarity: number }>>`
    WITH r AS (
      SELECT "vector" FROM "Embedding"
      WHERE "ownerType" = 'RESUME' AND "ownerId" = ${args.resumeId}
      LIMIT 1
    )
    SELECT j."ownerId" AS "jobId", 1 - (j."vector" <=> r."vector") AS similarity
    FROM "Embedding" j, r
    WHERE j."ownerType" = 'JOB' AND j."userId" = ${args.userId}
    ORDER BY j."vector" <=> r."vector" ASC
    LIMIT ${Prisma.sql`${limit}`};
  `;
  return rows;
}

export const _internal = { upsertEmbedding, getEmbeddingVector };
