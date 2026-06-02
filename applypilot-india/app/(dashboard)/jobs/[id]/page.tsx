import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  ArrowLeft,
  ExternalLink,
  RefreshCcw,
  Sparkles,
  Target,
  ClipboardList,
  Mail,
  FileText,
  AlertTriangle,
} from "lucide-react";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { requireUserId } from "@/lib/auth/session";
import { ParsedJobSchema } from "@/lib/ai/schemas";
import { cn } from "@/lib/utils/cn";
import {
  scoreBand,
  SCORE_BAND_LABEL,
  SCORE_BAND_TONE,
  APPLICATION_STATUS_LABEL,
  APPLICATION_STATUS_TONE,
} from "@/lib/utils/constants";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function JobDetailPage({ params }: PageProps) {
  const userId = await requireUserId();
  const { id } = await params;

  const job = await prisma.job.findFirst({
    where: { id, userId },
    select: {
      id: true,
      company: true,
      title: true,
      location: true,
      jobUrl: true,
      rawDescription: true,
      source: true,
      createdAt: true,
      parsed: { select: { data: true, modelUsed: true, updatedAt: true } },
      applications: {
        where: { userId },
        select: { id: true, status: true, matchScore: true, appliedAt: true, followUpAt: true },
        take: 1,
      },
    },
  });

  if (!job) notFound();

  const parsed = job.parsed
    ? ParsedJobSchema.safeParse(job.parsed.data)
    : null;
  const parsedOk = parsed?.success ? parsed.data : null;

  const latestAnalysis = await prisma.jobAnalysis.findFirst({
    where: { jobId: job.id },
    orderBy: { createdAt: "desc" },
    select: { id: true, overallScore: true, createdAt: true, resumeId: true },
  });

  const tracker = job.applications[0] ?? null;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link href="/dashboard" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Back to dashboard
      </Link>

      {/* ─── Header ─────────────────────────────────────────── */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">{job.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {job.company}
            {job.location ? ` · ${job.location}` : ""}
            {parsedOk?.workMode && parsedOk.workMode !== "unspecified" ? ` · ${parsedOk.workMode}` : ""}
          </p>
          {job.jobUrl && (
            <a
              href={job.jobUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline"
            >
              View original posting <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
        {tracker && (
          <span className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium",
            APPLICATION_STATUS_TONE[tracker.status],
          )}>
            <ClipboardList className="h-3 w-3" />
            {APPLICATION_STATUS_LABEL[tracker.status]}
          </span>
        )}
      </header>

      {/* ─── Score / analyze action ─────────────────────────── */}
      <ScorePanel
        jobId={job.id}
        latestAnalysis={latestAnalysis}
        canAnalyze={parsedOk !== null}
      />

      {/* ─── Parsed JD ──────────────────────────────────────── */}
      <section className="rounded-xl border bg-card p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Parsed job description
          </h2>
          {job.parsed && (
            <span className="text-xs text-muted-foreground">
              {job.parsed.modelUsed} · {formatDateTime(job.parsed.updatedAt)}
            </span>
          )}
        </div>

        {!job.parsed ? (
          <UnparsedActions jobId={job.id} />
        ) : !parsedOk ? (
          <div className="mt-3 flex items-center gap-2 text-sm text-destructive">
            <AlertTriangle className="h-4 w-4" />
            Stored parsed data is invalid.
            <ReparseInline jobId={job.id} />
          </div>
        ) : (
          <ParsedView data={parsedOk} jobId={job.id} />
        )}
      </section>

      {/* ─── Quick actions ──────────────────────────────────── */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <QuickAction
          icon={<Target className="h-4 w-4" />}
          label="View match analysis"
          disabled={!latestAnalysis}
          href={`/match/${job.id}`}
        />
        <QuickAction
          icon={<FileText className="h-4 w-4" />}
          label="Tailor resume"
          disabled={!latestAnalysis}
          href={`/match/${job.id}#tailor`}
        />
        <QuickAction
          icon={<Mail className="h-4 w-4" />}
          label="Recruiter messages"
          disabled={!parsedOk}
          href={`/messages/${job.id}`}
        />
        <SaveToTrackerForm
          jobId={job.id}
          alreadyTracked={tracker !== null}
        />
      </section>

      {/* ─── Raw description ────────────────────────────────── */}
      <details className="rounded-xl border bg-card">
        <summary className="cursor-pointer px-5 py-3 text-sm font-medium">
          Raw description ({job.rawDescription.length.toLocaleString()} chars)
        </summary>
        <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-b-xl border-t bg-secondary/30 px-5 py-3 text-xs text-muted-foreground">
{job.rawDescription}
        </pre>
      </details>
    </div>
  );
}

// ─── Score panel ─────────────────────────────────────────────

function ScorePanel({
  jobId,
  latestAnalysis,
  canAnalyze,
}: {
  jobId: string;
  latestAnalysis: { overallScore: number; createdAt: Date } | null;
  canAnalyze: boolean;
}) {
  if (!latestAnalysis) {
    return (
      <div className="rounded-xl border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">No match analysis yet</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {canAnalyze
                ? "Score this job against your primary resume."
                : "Parse the job description to enable analysis."}
            </p>
          </div>
          <form action={analyzeJobAction}>
            <input type="hidden" name="jobId" value={jobId} />
            <button
              type="submit"
              disabled={!canAnalyze}
              className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4" /> Analyze
            </button>
          </form>
        </div>
      </div>
    );
  }

  const band = scoreBand(latestAnalysis.overallScore);
  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-wide text-muted-foreground">Match score</div>
          <div className="mt-1 flex items-baseline gap-3">
            <span className={cn("text-4xl font-semibold", SCORE_BAND_TONE[band])}>
              {latestAnalysis.overallScore}
            </span>
            <span className={cn("text-sm font-medium", SCORE_BAND_TONE[band])}>
              {SCORE_BAND_LABEL[band]}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Analyzed {formatDateTime(latestAnalysis.createdAt)}
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href={`/match/${jobId}`}
            className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-2 text-sm font-medium hover:bg-secondary"
          >
            <Target className="h-4 w-4" /> View breakdown
          </Link>
          <form action={analyzeJobAction}>
            <input type="hidden" name="jobId" value={jobId} />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-2 text-sm font-medium hover:bg-secondary"
            >
              <RefreshCcw className="h-4 w-4" /> Re-analyze
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

// ─── Parsed-view subcomponent ────────────────────────────────

function ParsedView({ data, jobId }: { data: import("@/lib/ai/schemas").ParsedJob; jobId: string }) {
  return (
    <div className="mt-4 space-y-5">
      <Meta>
        {data.seniority !== "unspecified"      && <Pill label="Seniority"  text={data.seniority} />}
        {data.employmentType !== "unspecified" && <Pill label="Type"       text={data.employmentType} />}
        {data.workMode !== "unspecified"       && <Pill label="Work mode"  text={data.workMode} />}
        {(data.yearsExperienceMin != null || data.yearsExperienceMax != null) && (
          <Pill
            label="Experience"
            text={`${data.yearsExperienceMin ?? "?"}–${data.yearsExperienceMax ?? "?"} yrs`}
          />
        )}
        {data.domain && <Pill label="Domain" text={data.domain} />}
      </Meta>

      <KeywordGroup title="Required skills" tone="primary"  items={data.requiredSkills} />
      <KeywordGroup title="Preferred skills" tone="muted"   items={data.preferredSkills} />
      <KeywordGroup title="Tools"            tone="muted"   items={data.tools} />
      <KeywordGroup title="ATS keywords"     tone="muted"   items={data.keywords} />

      {data.responsibilities.length > 0 && (
        <Block title="Responsibilities">
          <ul className="list-inside list-disc space-y-1 text-sm">
            {data.responsibilities.map((r, i) => <li key={i}>{r}</li>)}
          </ul>
        </Block>
      )}

      {data.qualifications.length > 0 && (
        <Block title="Qualifications">
          <ul className="list-inside list-disc space-y-1 text-sm">
            {data.qualifications.map((q, i) => <li key={i}>{q}</li>)}
          </ul>
        </Block>
      )}

      <ReparseInline jobId={jobId} />
    </div>
  );
}

// ─── Server actions ──────────────────────────────────────────

async function analyzeJobAction(formData: FormData): Promise<void> {
  "use server";
  const userId = await requireUserId();
  const jobId  = String(formData.get("jobId") ?? "");
  if (!jobId) return;

  const owns = await prisma.job.findFirst({ where: { id: jobId, userId }, select: { id: true } });
  if (!owns) return;

  // Re-use the orchestrator route's logic by calling it directly; keeps this
  // page action simple and avoids drift. We import lazily to dodge SSR cycle.
  const url = new URL("/api/jobs/analyze", process.env.AUTH_URL ?? "http://localhost:3000");
  // Server-to-server; use direct module call instead of fetch to skip auth/cookies.

  const { calculateMatchScoreWithOllama, generateKeywordGapWithOllama } =
    await import("@/lib/ai/ollamaService");
  const { resumeJobSimilarity } = await import("@/lib/ai/embeddings");
  const { computeFinalScore, buildJobAnalysisRow } = await import("@/lib/ai/scoring");
  const { ParsedResumeSchema, ParsedJobSchema } = await import("@/lib/ai/schemas");

  const [job, resume] = await Promise.all([
    prisma.job.findFirst({
      where: { id: jobId, userId },
      select: { id: true, parsed: { select: { data: true } } },
    }),
    prisma.resume.findFirst({
      where: { userId, isPrimary: true },
      select: { id: true, parsed: { select: { data: true } } },
    }),
  ]);
  if (!job?.parsed?.data || !resume?.parsed?.data) return;

  const pResume = ParsedResumeSchema.safeParse(resume.parsed.data);
  const pJob    = ParsedJobSchema.safeParse(job.parsed.data);
  if (!pResume.success || !pJob.success) return;

  const [signals, gap, cosine] = await Promise.all([
    calculateMatchScoreWithOllama({ parsedResume: pResume.data, parsedJob: pJob.data }),
    generateKeywordGapWithOllama   ({ parsedResume: pResume.data, parsedJob: pJob.data }),
    resumeJobSimilarity({ resumeId: resume.id, jobId: job.id }).catch(() => undefined),
  ]);

  const finalScore = computeFinalScore({ signals, semanticCosine: cosine });
  const row = buildJobAnalysisRow({
    jobId: job.id,
    resumeId: resume.id,
    finalScore, signals, gap,
  });
  await prisma.jobAnalysis.create({ data: row });

  void url; // suppress unused — kept for clarity that we deliberately skip HTTP.
  revalidatePath(`/jobs/${jobId}`);
  redirect(`/match/${jobId}`);
}

async function parseJobAction(formData: FormData): Promise<void> {
  "use server";
  const userId = await requireUserId();
  const jobId  = String(formData.get("jobId") ?? "");
  if (!jobId) return;

  const job = await prisma.job.findFirst({
    where: { id: jobId, userId },
    select: { id: true, company: true, title: true, rawDescription: true },
  });
  if (!job) return;

  const { parseJobDescriptionWithOllama } = await import("@/lib/ai/ollamaService");
  const { embedAndStoreJob } = await import("@/lib/ai/embeddings");
  const parsed = await parseJobDescriptionWithOllama(job.rawDescription, {
    company: job.company,
    title:   job.title,
  });
  await prisma.parsedJobDescription.upsert({
    where:  { jobId: job.id },
    update: { data: parsed, modelUsed: process.env.OLLAMA_MAIN_MODEL ?? "qwen3:14b" },
    create: { jobId: job.id, data: parsed, modelUsed: process.env.OLLAMA_MAIN_MODEL ?? "qwen3:14b" },
  });
  try { await embedAndStoreJob({ userId, jobId: job.id, parsed }); } catch { /* non-fatal */ }
  revalidatePath(`/jobs/${jobId}`);
}

async function saveToTrackerAction(formData: FormData): Promise<void> {
  "use server";
  const userId = await requireUserId();
  const jobId  = String(formData.get("jobId") ?? "");
  if (!jobId) return;

  const owns = await prisma.job.findFirst({ where: { id: jobId, userId }, select: { id: true } });
  if (!owns) return;

  const latest = await prisma.jobAnalysis.findFirst({
    where: { jobId },
    orderBy: { createdAt: "desc" },
    select: { overallScore: true },
  });

  try {
    await prisma.application.create({
      data: {
        userId, jobId,
        status: "SAVED",
        matchScore: latest?.overallScore ?? null,
      },
    });
  } catch (err) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== "P2002") throw err;
    // Already exists — silently no-op.
  }
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/applications");
}

// ─── Inline action subcomponents ─────────────────────────────

function UnparsedActions({ jobId }: { jobId: string }) {
  return (
    <div className="mt-3 flex items-center justify-between gap-3">
      <p className="text-sm text-muted-foreground">Run the parser to extract skills, keywords and qualifications.</p>
      <form action={parseJobAction}>
        <input type="hidden" name="jobId" value={jobId} />
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
        >
          <RefreshCcw className="h-3.5 w-3.5" /> Parse JD
        </button>
      </form>
    </div>
  );
}

function ReparseInline({ jobId }: { jobId: string }) {
  return (
    <form action={parseJobAction} className="inline">
      <input type="hidden" name="jobId" value={jobId} />
      <button
        type="submit"
        className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
      >
        <RefreshCcw className="h-3 w-3" /> Re-parse
      </button>
    </form>
  );
}

function SaveToTrackerForm({ jobId, alreadyTracked }: { jobId: string; alreadyTracked: boolean }) {
  if (alreadyTracked) {
    return (
      <Link
        href="/applications"
        className="flex items-center justify-center gap-2 rounded-md border bg-card px-3 py-3 text-sm hover:bg-secondary"
      >
        <ClipboardList className="h-4 w-4" /> View in tracker
      </Link>
    );
  }
  return (
    <form action={saveToTrackerAction}>
      <input type="hidden" name="jobId" value={jobId} />
      <button
        type="submit"
        className="flex w-full items-center justify-center gap-2 rounded-md border bg-card px-3 py-3 text-sm hover:bg-secondary"
      >
        <ClipboardList className="h-4 w-4" /> Save to tracker
      </button>
    </form>
  );
}

// ─── Tiny presentational primitives ──────────────────────────

function Meta({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap gap-2">{children}</div>;
}

function Pill({ label, text }: { label: string; text: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-0.5 text-xs">
      <span className="text-muted-foreground">{label}:</span>
      <span className="font-medium capitalize">{text.replace(/_/g, " ")}</span>
    </span>
  );
}

function KeywordGroup({
  title, tone, items,
}: {
  title: string;
  tone: "primary" | "muted";
  items: string[];
}) {
  if (items.length === 0) return null;
  const cls = tone === "primary"
    ? "bg-primary/10 text-primary"
    : "bg-secondary text-foreground";
  return (
    <div>
      <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h4>
      <div className="flex flex-wrap gap-1.5">
        {items.map((it) => (
          <span key={it} className={cn("rounded-full px-2.5 py-0.5 text-xs", cls)}>{it}</span>
        ))}
      </div>
    </div>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h4>
      {children}
    </div>
  );
}

function QuickAction({
  icon, label, href, disabled,
}: {
  icon: React.ReactNode;
  label: string;
  href: string;
  disabled?: boolean;
}) {
  if (disabled) {
    return (
      <div className="flex cursor-not-allowed items-center justify-center gap-2 rounded-md border bg-card px-3 py-3 text-sm text-muted-foreground opacity-60">
        {icon} {label}
      </div>
    );
  }
  return (
    <Link
      href={href}
      className="flex items-center justify-center gap-2 rounded-md border bg-card px-3 py-3 text-sm hover:bg-secondary"
    >
      {icon} {label}
    </Link>
  );
}

function formatDateTime(d: Date): string {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit",
  }).format(d);
}
