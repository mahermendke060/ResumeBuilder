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

interface RouteCtx {
  params: Promise<{ id: string }>;
}

const APPLICATION_SELECT = {
  id: true,
  status: true,
  matchScore: true,
  appliedAt: true,
  followUpAt: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
  job: {
    select: { id: true, company: true, title: true, location: true, jobUrl: true },
  },
  resumeVersion: {
    select: { id: true, label: true, approvedByUser: true },
  },
} satisfies Prisma.ApplicationSelect;

// ─── GET /api/applications/:id ───────────────────────────────

export async function GET(_req: Request, ctx: RouteCtx) {
  let userId: string;
  try {
    userId = await requireUserId();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await ctx.params;
  const app = await prisma.application.findFirst({
    where: { id, userId },
    select: APPLICATION_SELECT,
  });
  if (!app) return NextResponse.json({ error: "Application not found" }, { status: 404 });
  return NextResponse.json({ application: app });
}

// ─── PATCH /api/applications/:id ─────────────────────────────

const PatchBody = z.object({
  status:          STATUS.optional(),
  resumeVersionId: z.string().min(1).nullable().optional(),
  matchScore:      z.number().int().min(0).max(100).nullable().optional(),
  appliedAt:       z.coerce.date().nullable().optional(),
  followUpAt:      z.coerce.date().nullable().optional(),
  notes:           z.string().max(4000).nullable().optional(),
}).refine(v => Object.keys(v).length > 0, { message: "At least one field is required" });

export async function PATCH(req: Request, ctx: RouteCtx) {
  let userId: string;
  try {
    userId = await requireUserId();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await ctx.params;
  const body = PatchBody.safeParse(await safeJson(req));
  if (!body.success) {
    return NextResponse.json({ error: "Invalid body", issues: body.error.issues }, { status: 400 });
  }

  // Confirm ownership before applying any changes.
  const existing = await prisma.application.findFirst({
    where: { id, userId },
    select: { id: true, status: true, appliedAt: true },
  });
  if (!existing) return NextResponse.json({ error: "Application not found" }, { status: 404 });

  // If a new resumeVersionId is supplied (non-null), verify ownership.
  if (body.data.resumeVersionId) {
    const rv = await prisma.resumeVersion.findFirst({
      where: { id: body.data.resumeVersionId, userId },
      select: { id: true },
    });
    if (!rv) return NextResponse.json({ error: "Resume version not found" }, { status: 404 });
  }

  // Auto-set appliedAt when transitioning into APPLIED for the first time,
  // unless the caller explicitly provided (or cleared) it.
  const data: Prisma.ApplicationUpdateInput = {};
  if (body.data.status !== undefined)          data.status = body.data.status;
  if (body.data.resumeVersionId !== undefined) {
    data.resumeVersion = body.data.resumeVersionId === null
      ? { disconnect: true }
      : { connect: { id: body.data.resumeVersionId } };
  }
  if (body.data.matchScore !== undefined)  data.matchScore = body.data.matchScore;
  if (body.data.followUpAt !== undefined)  data.followUpAt = body.data.followUpAt;
  if (body.data.notes !== undefined)       data.notes = body.data.notes;

  if (body.data.appliedAt !== undefined) {
    data.appliedAt = body.data.appliedAt;
  } else if (
    body.data.status === "APPLIED" &&
    existing.status !== "APPLIED" &&
    !existing.appliedAt
  ) {
    data.appliedAt = new Date();
  }

  const updated = await prisma.application.update({
    where: { id },
    data,
    select: APPLICATION_SELECT,
  });

  return NextResponse.json({ application: updated });
}

// ─── DELETE /api/applications/:id ────────────────────────────

export async function DELETE(_req: Request, ctx: RouteCtx) {
  let userId: string;
  try {
    userId = await requireUserId();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await ctx.params;
  const existing = await prisma.application.findFirst({
    where: { id, userId },
    select: { id: true },
  });
  if (!existing) return NextResponse.json({ error: "Application not found" }, { status: 404 });

  await prisma.application.delete({ where: { id } });
  return new NextResponse(null, { status: 204 });
}

// ─── Helpers ─────────────────────────────────────────────────

async function safeJson(req: Request): Promise<unknown> {
  try { return await req.json(); } catch { return {}; }
}
