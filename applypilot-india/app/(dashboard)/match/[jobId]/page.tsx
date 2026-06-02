import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  ArrowLeft,
  RefreshCcw,
  FileText,
  Mail,
  Sparkles,
  Target,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  GraduationCap,
} from "lucide-react";
import { prisma } from "@/lib/db/prisma";
import { requireUserId } from "@/lib/auth/session";
import {
  ParsedResumeSchema,
  ParsedJobSchema,
  type ParsedResume,
  type ParsedJob,
} from "@/lib/ai/schemas";
import { cn } from "@/lib/utils/cn";
import {
  scoreBand,
  SCORE_BAND_LABEL,
  SCORE_BAND_TONE,
} from "@/lib/utils/constants";
import { WEIGHTS } from "@/lib/ai/scoring";
import { TailorButton } from "@/components/TailorButton";

interface PageProps {
  params: Promise<{ jobId: string }>;
}

interface AnalysisDetails {
  weights?: Record<string, number>;
  components?: Record<string, number>;
  weighted?: Record<string, number>;
  rationale?: string;
  signals?: unknown;
  gap?: {
    matchedKeywords?: string[];
    missingKeywords?: string[];
    importantMissingSkills?: string[];
    toolsMissing?: string[];
    learningGaps?: Array<{ topic: string; why: string; suggestion?: string }>;
    honestSuggestions?: string[];
  };
}

export default async function MatchPage({ params }: PageProps) {
  const userId = await requireUserId();
  const { jobId } = await params;

  const job = await prisma.job.findFirst({
    where: { id: jobId, userId },
    select: {
      id: true,
      company: true,
      title: true,
      location: true,
      parsed: { select: { data: true } },
    },
  });
  if (!job) notFound();

  const analysis = await prisma.jobAnalysis.findFirst({
    where: { jobId },
    orderBy: { createdAt: "desc" },
  });

  if (!analysis) {
    return <NoAnalysis jobId={jobId} />;
  }

  const details = (analysis.details ?? {}) as AnalysisDetails;
  const band = scoreBand(analysis.overallScore);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link href={`/jobs/${jobId}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Back to job
      </Link>

      {/* ─── Hero score ─────────────────────────────────────── */}
      <section className="rounded-xl border bg-card p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Match analysis</p>
            <h1 className="mt-1 truncate text-2xl font-semibold tracking-tight md:text-3xl">
              {job.title}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {job.company}{job.location ? ` · ${job.location}` : ""}
            </p>
          </div>
          <div className="text-right">
            <div className={cn("text-6xl font-semibold leading-none", SCORE_BAND_TONE[band])}>
              {analysis.overallScore}
            </div>
            <div className={cn("mt-2 text-sm font-medium", SCORE_BAND_TONE[band])}>
              {SCORE_BAND_LABEL[band]}
            </div>
          </div>
        </div>

        {details.rationale && (
          <p className="mt-4 rounded-md bg-secondary/40 p-3 text-sm leading-relaxed">
            {details.rationale}
          </p>
        )}

        <div className="mt-5 flex flex-wrap gap-2">
          <TailorButton jobId={jobId} />
          <Link
            href={`/messages/${jobId}`}
            className="inline-flex items-center gap-2 rounded-md border bg-background px-4 py-2 text-sm font-medium hover:bg-secondary"
          >
            <Mail className="h-4 w-4" /> Generate messages
          </Link>
          <form action={rescoreAction}>
            <input type="hidden" name="jobId" value={jobId} />
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-md border bg-background px-4 py-2 text-sm font-medium hover:bg-secondary"
            >
              <RefreshCcw className="h-4 w-4" /> Re-analyze
            </button>
          </form>
        </div>
      </section>

      {/* ─── Score breakdown ────────────────────────────────── */}
      <section>
        <SectionHeading icon={<Target className="h-4 w-4" />} title="Score breakdown" />
        <div className="mt-3 rounded-xl border bg-card divide-y">
          <ScoreRow label="Required skills"            score={analysis.requiredSkillsScore} weight={WEIGHTS.requiredSkills} />
          <ScoreRow label="Keyword match"              score={analysis.keywordScore}        weight={WEIGHTS.keywords} />
          <ScoreRow label="Experience relevance"       score={analysis.experienceScore}     weight={WEIGHTS.experience} />
          <ScoreRow label="Role / title alignment"     score={analysis.roleAlignmentScore}  weight={WEIGHTS.roleAlignment} />
          <ScoreRow label="Semantic similarity"        score={analysis.semanticScore}       weight={WEIGHTS.semanticSimilarity} />
          <ScoreRow label="Education & certifications" score={analysis.educationScore}      weight={WEIGHTS.educationCertifications} />
          <ScoreRow label="Location preference"        score={analysis.locationScore}       weight={WEIGHTS.locationPreference} />
        </div>
      </section>

      {/* ─── Keyword gap ────────────────────────────────────── */}
      <section className="grid gap-4 lg:grid-cols-2">
        <KeywordCard
          icon={<CheckCircle2 className="h-4 w-4 text-success" />}
          title="Matched keywords"
          tone="success"
          items={analysis.matchedKeywords}
          empty="No keyword overlap detected."
        />
        <KeywordCard
          icon={<XCircle className="h-4 w-4 text-destructive" />}
          title="Missing keywords"
          tone="destructive"
          items={analysis.missingKeywords}
          empty="No missing keywords — clean sweep."
        />
        <KeywordCard
          icon={<AlertTriangle className="h-4 w-4 text-warning" />}
          title="Important missing skills"
          tone="warning"
          items={analysis.importantMissing}
          empty="None of the must-haves are missing."
        />
        <KeywordCard
          icon={<XCircle className="h-4 w-4 text-warning" />}
          title="Tools missing"
          tone="warning"
          items={analysis.toolsMissing}
          empty="No tooling gaps."
        />
      </section>

      {/* ─── Learning gaps ──────────────────────────────────── */}
      {(details.gap?.learningGaps ?? []).length > 0 && (
        <section>
          <SectionHeading icon={<GraduationCap className="h-4 w-4" />} title="Learning gaps" />
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {details.gap!.learningGaps!.map((g, i) => (
              <div key={i} className="rounded-xl border bg-card p-4">
                <h4 className="text-sm font-semibold">{g.topic}</h4>
                <p className="mt-1 text-sm text-muted-foreground">{g.why}</p>
                {g.suggestion && (
                  <p className="mt-2 rounded-md bg-secondary/40 p-2 text-xs">{g.suggestion}</p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ─── Honest suggestions ─────────────────────────────── */}
      {(details.gap?.honestSuggestions ?? []).length > 0 && (
        <section>
          <SectionHeading icon={<FileText className="h-4 w-4" />} title="Suggestions" />
          <ul className="mt-3 space-y-2 rounded-xl border bg-card p-5">
            {details.gap!.honestSuggestions!.map((s, i) => (
              <li key={i} className="flex gap-2 text-sm">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                <span>{s}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="text-xs text-muted-foreground">
        We never inject claims your resume doesn&apos;t support. Missing skills become learning gaps, not fabricated bullet points.
      </p>
    </div>
  );
}

// ─── No-analysis fallback ────────────────────────────────────

function NoAnalysis({ jobId }: { jobId: string }) {
  return (
    <div className="mx-auto max-w-2xl space-y-4 text-center">
      <h1 className="text-2xl font-semibold">No analysis yet</h1>
      <p className="text-sm text-muted-foreground">
        Run an analysis from the job page to compare it with your primary resume.
      </p>
      <Link
        href={`/jobs/${jobId}`}
        className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
      >
        Go to job <ArrowLeft className="h-4 w-4 rotate-180" />
      </Link>
    </div>
  );
}

// ─── Server actions ──────────────────────────────────────────

async function rescoreAction(formData: FormData): Promise<void> {
  "use server";
  const userId = await requireUserId();
  const jobId  = String(formData.get("jobId") ?? "");
  if (!jobId) return;

  const {
    calculateMatchScoreWithOllama,
    generateKeywordGapWithOllama,
  } = await import("@/lib/ai/ollamaService");
  const { resumeJobSimilarity } = await import("@/lib/ai/embeddings");
  const { computeFinalScore, buildJobAnalysisRow } = await import("@/lib/ai/scoring");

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
    jobId: job.id, resumeId: resume.id, finalScore, signals, gap,
  });
  await prisma.jobAnalysis.create({ data: row });

  revalidatePath(`/match/${jobId}`);
  redirect(`/match/${jobId}`);
}

// ─── Presentational primitives ───────────────────────────────

function SectionHeading({ icon, title }: { icon: React.ReactNode; title: string }) {
  return (
    <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
      {icon} {title}
    </h2>
  );
}

function ScoreRow({ label, score, weight }: { label: string; score: number; weight: number }) {
  const band = scoreBand(score);
  return (
    <div className="flex items-center gap-4 px-5 py-3">
      <div className="w-44 shrink-0 text-sm font-medium">{label}</div>
      <div className="flex-1">
        <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
          <div
            className={cn(
              "h-full rounded-full",
              band === "STRONG" ? "bg-success"
              : band === "GOOD" ? "bg-primary"
              : band === "FAIR" ? "bg-warning"
              : "bg-destructive",
            )}
            style={{ width: `${score}%` }}
          />
        </div>
      </div>
      <div className="w-20 shrink-0 text-right text-sm font-semibold tabular-nums">
        {score}
        <span className="ml-1 text-xs font-normal text-muted-foreground">/100</span>
      </div>
      <div className="hidden w-20 shrink-0 text-right text-xs text-muted-foreground sm:block">
        Weight {Math.round(weight * 100)}%
      </div>
    </div>
  );
}

function KeywordCard({
  icon, title, tone, items, empty,
}: {
  icon: React.ReactNode;
  title: string;
  tone: "success" | "warning" | "destructive";
  items: string[];
  empty: string;
}) {
  const pillCls =
    tone === "success" ? "bg-success/15 text-success"
    : tone === "destructive" ? "bg-destructive/15 text-destructive"
    : "bg-warning/15 text-warning";
  return (
    <div className="rounded-xl border bg-card p-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold">{icon} {title}</h3>
      {items.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {items.map((it) => (
            <span key={it} className={cn("rounded-full px-2.5 py-0.5 text-xs", pillCls)}>{it}</span>
          ))}
        </div>
      )}
    </div>
  );
}
