import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireUserId } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  company:        z.string().trim().min(1).max(200),
  title:          z.string().trim().min(1).max(200),
  location:       z.string().trim().max(200).optional().nullable(),
  jobUrl:         z.string().trim().url().max(2000).optional().nullable(),
  rawDescription: z.string().trim().min(50, "Job description must be at least 50 characters").max(30_000),
  source:         z.enum(["manual", "linkedin", "naukri"]).default("manual"),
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

  const job = await prisma.job.create({
    data: {
      userId,
      company:        body.data.company,
      title:          body.data.title,
      location:       body.data.location ?? null,
      jobUrl:         body.data.jobUrl ?? null,
      rawDescription: body.data.rawDescription,
      source:         body.data.source,
    },
    select: {
      id: true,
      company: true,
      title: true,
      location: true,
      jobUrl: true,
      source: true,
      createdAt: true,
    },
  });

  return NextResponse.json({ job }, { status: 201 });
}

async function safeJson(req: Request): Promise<unknown> {
  try { return await req.json(); } catch { return {}; }
}
