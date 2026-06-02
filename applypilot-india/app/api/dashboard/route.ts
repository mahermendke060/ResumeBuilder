import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireUserId } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALL_STATUSES = [
  "SAVED",
  "READY_TO_APPLY",
  "APPLIED",
  "RECRUITER_CONTACTED",
  "INTERVIEW",
  "REJECTED",
  "OFFER",
] as const;

export async function GET() {
  let userId: string;
  try {
    userId = await requireUserId();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const today = startOfDayUtc(new Date());

  const [
    primaryResume,
    profile,
    statusCounts,
    recentMatches,
    recommendations,
    totalsRaw,
  ] = await Promise.all([
    prisma.resume.findFirst({
      where: { userId, isPrimary: true },
      select: {
        id: true,
        fileName: true,
        createdAt: true,
        parsed: { select: { id: true, approvedByUser: true, updatedAt: true } },
      },
    }),
    prisma.userProfile.findUnique({
      where: { userId },
      select: {
        phone: true, location: true, currentTitle: true, yearsExperience: true,
        preferredCities: true, preferredRoles: true, linkedinUrl: true,
      },
    }),
    prisma.application.groupBy({
      by: ["status"],
      where: { userId },
      _count: { _all: true },
    }),
    prisma.jobAnalysis.findMany({
      where: { job: { userId } },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: {
        id: true,
        overallScore: true,
        createdAt: true,
        job: { select: { id: true, company: true, title: true, location: true } },
      },
    }),
    prisma.dailyJobRecommendation.findMany({
      where: { userId, forDate: today },
      orderBy: { rankScore: "desc" },
      take: 5,
      select: {
        id: true,
        rankScore: true,
        reason: true,
        jobId: true,
      },
    }),
    prisma.$queryRaw<Array<{ resumes: bigint; jobs: bigint; versions: bigint }>>`
      SELECT
        (SELECT COUNT(*) FROM "Resume"        WHERE "userId" = ${userId}) AS "resumes",
        (SELECT COUNT(*) FROM "Job"           WHERE "userId" = ${userId}) AS "jobs",
        (SELECT COUNT(*) FROM "ResumeVersion" WHERE "userId" = ${userId}) AS "versions";
    `,
  ]);

  // Hydrate recommendation jobs in one round-trip.
  const recJobIds = recommendations.map(r => r.jobId);
  const recJobs = recJobIds.length
    ? await prisma.job.findMany({
        where: { id: { in: recJobIds }, userId },
        select: { id: true, company: true, title: true, location: true, jobUrl: true },
      })
    : [];
  const recJobsById = new Map(recJobs.map(j => [j.id, j]));

  // ─── Build response ────────────────────────────────────────

  const resumeStatus = buildResumeStatus(primaryResume);
  const profileCompleteness = computeProfileCompleteness(profile);
  const applications = buildAppStats(statusCounts);
  const totals = totalsRaw[0]
    ? {
        resumes:        Number(totalsRaw[0].resumes),
        jobs:           Number(totalsRaw[0].jobs),
        resumeVersions: Number(totalsRaw[0].versions),
      }
    : { resumes: 0, jobs: 0, resumeVersions: 0 };

  return NextResponse.json({
    resumeStatus,
    profileCompleteness,
    applications,
    totals,
    recentMatches,
    todaysRecommendations: recommendations.map(r => ({
      id: r.id,
      rankScore: r.rankScore,
      reason: r.reason,
      job: recJobsById.get(r.jobId) ?? null,
    })).filter(r => r.job),
  });
}

// ─── Helpers ─────────────────────────────────────────────────

type PrimaryResume = Awaited<ReturnType<typeof prisma.resume.findFirst>> | null;

function buildResumeStatus(r: PrimaryResume) {
  if (!r) return { state: "MISSING" as const };
  if (!r.parsed) return { state: "UNPARSED" as const, resumeId: r.id, fileName: r.fileName };
  if (!r.parsed.approvedByUser) {
    return {
      state: "AWAITING_APPROVAL" as const,
      resumeId: r.id,
      fileName: r.fileName,
      parsedAt: r.parsed.updatedAt,
    };
  }
  return {
    state: "READY" as const,
    resumeId: r.id,
    fileName: r.fileName,
    parsedAt: r.parsed.updatedAt,
  };
}

function computeProfileCompleteness(p: {
  phone: string | null;
  location: string | null;
  currentTitle: string | null;
  yearsExperience: number | null;
  preferredCities: string[];
  preferredRoles: string[];
  linkedinUrl: string | null;
} | null): { percent: number; missing: string[] } {
  if (!p) return { percent: 0, missing: ["profile"] };
  const checks: Array<[string, boolean]> = [
    ["phone",            !!p.phone?.trim()],
    ["location",         !!p.location?.trim()],
    ["currentTitle",     !!p.currentTitle?.trim()],
    ["yearsExperience",  p.yearsExperience != null],
    ["preferredCities",  p.preferredCities.length > 0],
    ["preferredRoles",   p.preferredRoles.length > 0],
    ["linkedinUrl",      !!p.linkedinUrl?.trim()],
  ];
  const filled = checks.filter(([, ok]) => ok).length;
  return {
    percent: Math.round((filled / checks.length) * 100),
    missing: checks.filter(([, ok]) => !ok).map(([k]) => k),
  };
}

function buildAppStats(rows: Array<{ status: typeof ALL_STATUSES[number]; _count: { _all: number } }>) {
  const counts = Object.fromEntries(ALL_STATUSES.map(s => [s, 0])) as Record<typeof ALL_STATUSES[number], number>;
  for (const r of rows) counts[r.status] = r._count._all;
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return { byStatus: counts, total };
}

function startOfDayUtc(d: Date): Date {
  const x = new Date(d);
  x.setUTCHours(0, 0, 0, 0);
  return x;
}
