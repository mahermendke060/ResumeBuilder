import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { requireUserId } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUS = z.enum([
  "SAVED",
  "READY_TO_APPLY",
  "APPLIED",
  "RECRUITER_CONTACTED",
  "INTERVIEW",
  "REJECTED",
  "OFFER",
]);

// ─── GET /api/applications ───────────────────────────────────
// List + filter the current user's applications.

const ListQuery = z.object({
  status:   STATUS.optional(),
  q:        z.string().trim().min(1).max(120).optional(),  // search company/title
  limit:    z.coerce.number().int().min(1).max(100).default(50),
  offset:   z.coerce.number().int().min(0).default(0),
});

export async function GET(req: Request) {
  let userId: string;
  try {
    userId = await requireUserId();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const parsed = ListQuery.safeParse({
    status: searchParams.get("status") ?? undefined,
    q:      searchParams.get("q")      ?? undefined,
    limit:  searchParams.get("limit")  ?? undefined,
    offset: searchParams.get("offset") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid query", issues: parsed.error.issues }, { status: 400 });
  }
  const { status, q, limit, offset } = parsed.data;

  const where: Prisma.ApplicationWhereInput = {
    userId,
    ...(status ? { status } : {}),
    ...(q ? {
      job: {
        OR: [
          { company: { contains: q, mode: "insensitive" } },
          { title:   { contains: q, mode: "insensitive" } },
        ],
      },
    } : {}),
  };

  const [items, total] = await Promise.all([
    prisma.application.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }],
      take: limit,
      skip: offset,
      select: {
        id: true,
        status: true,
        matchScore: true,
        appliedAt: true,
        followUpAt: true,
        notes: true,
        createdAt: true,
        updatedAt: true,
        job: {
          select: {
            id: true,
            company: true,
            title: true,
            location: true,
            jobUrl: true,
          },
        },
        resumeVersion: {
          select: { id: true, label: true },
        },
      },
    }),
    prisma.application.count({ where }),
  ]);

  return NextResponse.json({ items, total, limit, offset });
}

// ─── POST /api/applications ──────────────────────────────────
// Create a tracker entry. If one already exists for (userId, jobId), return 409
// with the existing id so the client can navigate/PATCH instead.

const CreateBody = z.object({
  jobId:           z.string().min(1),
  resumeVersionId: z.string().min(1).optional(),
  status:          STATUS.default("SAVED"),
  appliedAt:       z.coerce.date().optional(),
  followUpAt:      z.coerce.date().optional(),
  notes:           z.string().max(4000).optional(),
});

export async function POST(req: Request) {
  let userId: string;
  try {
    userId = await requireUserId();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = CreateBody.safeParse(await safeJson(req));
  if (!body.success) {
    return NextResponse.json({ error: "Invalid body", issues: body.error.issues }, { status: 400 });
  }
  const { jobId, resumeVersionId, status, appliedAt, followUpAt, notes } = body.data;

  // Verify ownership of job (and optional resume version) before insert.
  const job = await prisma.job.findFirst({ where: { id: jobId, userId }, select: { id: true } });
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  if (resumeVersionId) {
    const rv = await prisma.resumeVersion.findFirst({
      where: { id: resumeVersionId, userId },
      select: { id: true },
    });
    if (!rv) return NextResponse.json({ error: "Resume version not found" }, { status: 404 });
  }

  // Pull the latest match score (if any) so the tracker shows it without a join.
  const latest = await prisma.jobAnalysis.findFirst({
    where: { jobId },
    orderBy: { createdAt: "desc" },
    select: { overallScore: true },
  });

  // Default appliedAt when status moves directly to APPLIED.
  const effectiveAppliedAt = appliedAt ?? (status === "APPLIED" ? new Date() : undefined);

  try {
    const app = await prisma.application.create({
      data: {
        userId,
        jobId,
        resumeVersionId: resumeVersionId ?? null,
        status,
        matchScore: latest?.overallScore ?? null,
        appliedAt:  effectiveAppliedAt ?? null,
        followUpAt: followUpAt ?? null,
        notes:      notes ?? null,
      },
      select: {
        id: true,
        status: true,
        matchScore: true,
        appliedAt: true,
        followUpAt: true,
        notes: true,
        createdAt: true,
        job: { select: { id: true, company: true, title: true, location: true, jobUrl: true } },
        resumeVersion: { select: { id: true, label: true } },
      },
    });
    return NextResponse.json({ application: app }, { status: 201 });
  } catch (err) {
    // P2002 = unique constraint violation on (userId, jobId).
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const existing = await prisma.application.findUnique({
        where: { userId_jobId: { userId, jobId } },
        select: { id: true, status: true },
      });
      return NextResponse.json(
        { error: "Application already exists for this job", existing },
        { status: 409 },
      );
    }
    return NextResponse.json({ error: "Failed to create application" }, { status: 500 });
  }
}

async function safeJson(req: Request): Promise<unknown> {
  try { return await req.json(); } catch { return {}; }
}
