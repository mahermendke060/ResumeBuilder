import Link from "next/link";
import { revalidatePath } from "next/cache";
import {
  Briefcase,
  ClipboardList,
  FileText,
  RefreshCcw,
  Sparkles,
  TrendingUp,
  Upload,
  AlertTriangle,
  CheckCircle2,
  Clock,
} from "lucide-react";
import { prisma } from "@/lib/db/prisma";
import { requireUserId } from "@/lib/auth/session";
import { ParsedResumeSchema, ParsedJobSchema } from "@/lib/ai/schemas";
import { rankJobsForUser } from "@/lib/ai/ollamaService";
import { nearestJobsForResume } from "@/lib/ai/embeddings";
import {
  APPLICATION_STATUSES,
  APPLICATION_STATUS_LABEL,
  APPLICATION_STATUS_TONE,
  scoreBand,
  SCORE_BAND_TONE,
  SCORE_BAND_LABEL,
} from "@/lib/utils/constants";
import { cn } from "@/lib/utils/cn";
import type { ApplicationStatus } from "@prisma/client";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const userId = await requireUserId();
  const today = startOfDayUtc(new Date());

  const [
    primaryResume,
    profile,
    statusCounts,
    recentMatches,
    recommendations,
  ] = await Promise.all([
    prisma.resume.findFirst({
      where: { userId, isPrimary: true },
      select: {
        id: true,
        fileName: true,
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
      select: { id: true, jobId: true, rankScore: true, reason: true },
    }),
  ]);

  // Hydrate recommendation jobs.
  const recJobIds = recommendations.map(r => r.jobId);
  const recJobs = recJobIds.length
    ? await prisma.job.findMany({
        where: { id: { in: recJobIds }, userId },
        select: { id: true, company: true, title: true, location: true },
      })
    : [];
  const recJobsById = new Map(recJobs.map(j => [j.id, j]));

  const completeness = computeCompleteness(profile);
  const counts = denseStatusCounts(statusCounts);
  const totalApps = Object.values(counts).reduce((a, b) => a + b, 0);
  const resumeState = computeResumeState(primaryResume);

  return (
    <div className="space-y-8">
      {/* ─── Header + quick action ───────────────────────────── */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">Dashboard</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Paste a job description to score it against your resume in seconds.
          </p>
        </div>
        <Link
          href="/jobs/new"
          className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          <Sparkles className="h-4 w-4" /> Paste Job Description
        </Link>
      </header>

      {/* ─── Status row: resume + profile completeness ───────── */}
      <div className="grid gap-4 md:grid-cols-2">
        <ResumeCard state={resumeState} />
        <ProfileCard percent={completeness.percent} missing={completeness.missing} />
      </div>

      {/* ─── Application stats ───────────────────────────────── */}
      <section>
        <SectionHeading icon={<ClipboardList className="h-4 w-4" />} title="Applications" subtitle={`${totalApps} total`} />
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {APPLICATION_STATUSES.map((s) => (
            <StatPill key={s} status={s} count={counts[s]} />
          ))}
        </div>
        {totalApps === 0 && (
          <EmptyHint text="No applications tracked yet. Save a job from a match analysis to start." />
        )}
      </section>

      {/* ─── Recent matches ──────────────────────────────────── */}
      <section>
        <SectionHeading icon={<TrendingUp className="h-4 w-4" />} title="Recent matches" />
        <div className="mt-3 rounded-xl border bg-card">
          {recentMatches.length === 0 ? (
            <EmptyHint text="No match analyses yet. Add a job and click Analyze." />
          ) : (
            <ul className="divide-y">
              {recentMatches.map((m) => {
                const band = scoreBand(m.overallScore);
                return (
                  <li key={m.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <Link
                        href={`/match/${m.job.id}`}
                        className="block truncate text-sm font-medium hover:underline"
                      >
                        {m.job.title}
                      </Link>
                      <p className="truncate text-xs text-muted-foreground">
                        {m.job.company}{m.job.location ? ` · ${m.job.location}` : ""}
                      </p>
                    </div>
                    <div className="text-right">
                      <div className={cn("text-lg font-semibold", SCORE_BAND_TONE[band])}>
                        {m.overallScore}
                      </div>
                      <div className="text-[11px] text-muted-foreground">{SCORE_BAND_LABEL[band]}</div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      {/* ─── Today's recommendations ─────────────────────────── */}
      <section>
        <SectionHeading
          icon={<Briefcase className="h-4 w-4" />}
          title="Today's recommended jobs"
          action={
            <form action={refreshRecommendationsAction}>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
                title="Re-run recommendation ranking"
              >
                <RefreshCcw className="h-3.5 w-3.5" /> Refresh
              </button>
            </form>
          }
        />
        <div className="mt-3 rounded-xl border bg-card">
          {recommendations.length === 0 ? (
            <EmptyHint text="No recommendations for today yet. Add some jobs to populate this list." />
          ) : (
            <ul className="divide-y">
              {recommendations.map((r) => {
                const job = recJobsById.get(r.jobId);
                if (!job) return null;
                return (
                  <li key={r.id} className="flex items-start justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <Link
                        href={`/jobs/${job.id}`}
                        className="block truncate text-sm font-medium hover:underline"
                      >
                        {job.title}
                      </Link>
                      <p className="truncate text-xs text-muted-foreground">
                        {job.company}{job.location ? ` · ${job.location}` : ""}
                      </p>
                      {r.reason && (
                        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                          {r.reason}
                        </p>
                      )}
                    </div>
                    <div className="text-right text-xs text-muted-foreground">
                      Fit {Math.round(r.rankScore * 100)}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}

// ─── Subcomponents (inline; not yet extracted) ────────────────

function SectionHeading({ icon, title, subtitle, action }: {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between">
      <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        {icon} {title}
      </h2>
      <div className="flex items-center gap-2">
        {subtitle && <span className="text-xs text-muted-foreground">{subtitle}</span>}
        {action}
      </div>
    </div>
  );
}

function StatPill({ status, count }: { status: ApplicationStatus; count: number }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <div className="text-2xl font-semibold">{count}</div>
      <div className={cn("mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-medium", APPLICATION_STATUS_TONE[status])}>
        {APPLICATION_STATUS_LABEL[status]}
      </div>
    </div>
  );
}

type ResumeState =
  | { kind: "MISSING" }
  | { kind: "UNPARSED";          fileName: string; resumeId: string }
  | { kind: "AWAITING_APPROVAL"; fileName: string; resumeId: string }
  | { kind: "READY";             fileName: string; resumeId: string };

function ResumeCard({ state }: { state: ResumeState }) {
  if (state.kind === "MISSING") {
    return (
      <ActionCard
        tone="warning"
        icon={<Upload className="h-4 w-4" />}
        title="Upload your resume"
        description="PDF or DOCX. We'll extract and parse it locally."
        href="/resume/upload"
        cta="Upload"
      />
    );
  }
  if (state.kind === "UNPARSED") {
    return (
      <ActionCard
        tone="warning"
        icon={<Clock className="h-4 w-4" />}
        title="Resume needs parsing"
        description={state.fileName}
        href={`/resume/${state.resumeId}`}
        cta="Parse"
      />
    );
  }
  if (state.kind === "AWAITING_APPROVAL") {
    return (
      <ActionCard
        tone="warning"
        icon={<AlertTriangle className="h-4 w-4" />}
        title="Review parsed profile"
        description={`${state.fileName} — approve before scoring jobs.`}
        href={`/resume/${state.resumeId}`}
        cta="Review"
      />
    );
  }
  return (
    <ActionCard
      tone="success"
      icon={<CheckCircle2 className="h-4 w-4" />}
      title="Resume is ready"
      description={state.fileName}
      href={`/resume/${state.resumeId}`}
      cta="View"
    />
  );
}

function ProfileCard({ percent, missing }: { percent: number; missing: string[] }) {
  const tone = percent >= 80 ? "success" : percent >= 50 ? "primary" : "warning";
  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <FileText className="h-4 w-4 text-muted-foreground" />
          Profile completeness
        </div>
        <span className={cn(
          "text-sm font-semibold",
          tone === "success" ? "text-success" : tone === "warning" ? "text-warning" : "text-primary",
        )}>
          {percent}%
        </span>
      </div>
      <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-secondary">
        <div
          className={cn(
            "h-full rounded-full transition-all",
            tone === "success" ? "bg-success" : tone === "warning" ? "bg-warning" : "bg-primary",
          )}
          style={{ width: `${percent}%` }}
        />
      </div>
      {missing.length > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          Add: {missing.slice(0, 4).join(", ")}{missing.length > 4 ? "…" : ""}
        </p>
      )}
      <Link
        href="/settings"
        className="mt-3 inline-block text-xs font-medium text-primary hover:underline"
      >
        Update profile →
      </Link>
    </div>
  );
}

function ActionCard({
  tone, icon, title, description, href, cta,
}: {
  tone: "success" | "warning" | "primary";
  icon: React.ReactNode;
  title: string;
  description: string;
  href: string;
  cta: string;
}) {
  const toneClass =
    tone === "success" ? "border-success/30 bg-success/5"
    : tone === "warning" ? "border-warning/30 bg-warning/5"
    : "border-primary/30 bg-primary/5";
  return (
    <div className={cn("flex items-center justify-between gap-3 rounded-xl border p-5", toneClass)}>
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-sm font-semibold">{icon}{title}</div>
        <p className="mt-1 truncate text-xs text-muted-foreground">{description}</p>
      </div>
      <Link
        href={href}
        className="rounded-md bg-background px-3 py-1.5 text-xs font-medium hover:bg-secondary"
      >
        {cta}
      </Link>
    </div>
  );
}

function EmptyHint({ text }: { text: string }) {
  return <p className="px-4 py-6 text-center text-sm text-muted-foreground">{text}</p>;
}

// ─── Server actions ──────────────────────────────────────────

async function refreshRecommendationsAction(): Promise<void> {
  "use server";
  const userId = await requireUserId();

  const resume = await prisma.resume.findFirst({
    where: { userId, isPrimary: true },
    select: { id: true, parsed: { select: { data: true } } },
  });
  if (!resume?.parsed?.data) return;

  const parsedResult = ParsedResumeSchema.safeParse(resume.parsed.data);
  if (!parsedResult.success) return;

  let candidates: Array<{ jobId: string; similarity: number }> = [];
  try {
    candidates = await nearestJobsForResume({ userId, resumeId: resume.id, limit: 20 });
  } catch { return; }
  if (candidates.length === 0) { revalidatePath("/dashboard"); return; }

  const jobIds = candidates.map((c) => c.jobId);
  const jobs = await prisma.job.findMany({
    where: { id: { in: jobIds }, userId, parsed: { isNot: null } },
    select: { id: true, parsed: { select: { data: true } } },
  });
  const cosineByJob = new Map(candidates.map((c) => [c.jobId, c.similarity]));

  const jobsForLlm: Array<{ id: string; parsed: import("@/lib/ai/schemas").ParsedJob }> = [];
  for (const j of jobs) {
    const p = ParsedJobSchema.safeParse(j.parsed?.data);
    if (p.success) jobsForLlm.push({ id: j.id, parsed: p.data });
  }
  if (jobsForLlm.length === 0) { revalidatePath("/dashboard"); return; }

  let llmRanks: Map<string, { rankScore: number; reason: string }> | null = null;
  try {
    const ranked = await rankJobsForUser({ parsedResume: parsedResult.data, jobs: jobsForLlm });
    llmRanks = new Map(ranked.rankings.map((r) => [r.jobId, { rankScore: r.rankScore, reason: r.reason }]));
  } catch { llmRanks = null; }

  const forDate = startOfDayUtc(new Date());
  const toStore = jobsForLlm
    .map(({ id }) => {
      const cos = cosineByJob.get(id) ?? 0;
      const llm = llmRanks?.get(id);
      const score = llm
        ? clamp01(0.6 * clamp01(llm.rankScore) + 0.4 * clamp01(cos))
        : clamp01(cos);
      return { jobId: id, rankScore: score, reason: llm?.reason ?? null };
    })
    .sort((a, b) => b.rankScore - a.rankScore)
    .slice(0, 10);

  await prisma.$transaction([
    prisma.dailyJobRecommendation.deleteMany({ where: { userId, forDate } }),
    prisma.dailyJobRecommendation.createMany({
      data: toStore.map((r) => ({ userId, jobId: r.jobId, forDate, rankScore: r.rankScore, reason: r.reason })),
      skipDuplicates: true,
    }),
  ]);

  revalidatePath("/dashboard");
}

// ─── Pure helpers ────────────────────────────────────────────

function computeResumeState(r: {
  id: string;
  fileName: string;
  parsed: { approvedByUser: boolean; updatedAt: Date } | null;
} | null): ResumeState {
  if (!r) return { kind: "MISSING" };
  if (!r.parsed) return { kind: "UNPARSED", fileName: r.fileName, resumeId: r.id };
  if (!r.parsed.approvedByUser) return { kind: "AWAITING_APPROVAL", fileName: r.fileName, resumeId: r.id };
  return { kind: "READY", fileName: r.fileName, resumeId: r.id };
}

function computeCompleteness(p: {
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
    ["current title",    !!p.currentTitle?.trim()],
    ["years experience", p.yearsExperience != null],
    ["preferred cities", p.preferredCities.length > 0],
    ["preferred roles",  p.preferredRoles.length > 0],
    ["LinkedIn",         !!p.linkedinUrl?.trim()],
  ];
  const filled = checks.filter(([, ok]) => ok).length;
  return {
    percent: Math.round((filled / checks.length) * 100),
    missing: checks.filter(([, ok]) => !ok).map(([k]) => k),
  };
}

function denseStatusCounts(rows: Array<{ status: ApplicationStatus; _count: { _all: number } }>): Record<ApplicationStatus, number> {
  const counts = Object.fromEntries(APPLICATION_STATUSES.map(s => [s, 0])) as Record<ApplicationStatus, number>;
  for (const r of rows) counts[r.status] = r._count._all;
  return counts;
}

function startOfDayUtc(d: Date): Date {
  const x = new Date(d);
  x.setUTCHours(0, 0, 0, 0);
  return x;
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}
