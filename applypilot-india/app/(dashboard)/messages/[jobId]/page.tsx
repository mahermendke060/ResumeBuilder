import Link from "next/link";
import { notFound } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  ArrowLeft,
  Linkedin,
  Mail,
  MessageCircle,
  FileText,
  Sparkles,
  CheckCircle2,
  RefreshCcw,
  AlertTriangle,
} from "lucide-react";
import { prisma } from "@/lib/db/prisma";
import { requireUserId } from "@/lib/auth/session";
import { ParsedResumeSchema, ParsedJobSchema } from "@/lib/ai/schemas";
import { cn } from "@/lib/utils/cn";
import { CopyButton } from "./copy-button";
import type { MessageKind } from "@prisma/client";

interface PageProps {
  params: Promise<{ jobId: string }>;
}

const FAST_MODEL = process.env.OLLAMA_FAST_MODEL ?? "qwen3:8b";

export default async function MessagesPage({ params }: PageProps) {
  const userId = await requireUserId();
  const { jobId } = await params;

  const job = await prisma.job.findFirst({
    where: { id: jobId, userId },
    select: {
      id: true, company: true, title: true,
      parsed: { select: { data: true } },
    },
  });
  if (!job) notFound();

  const [linkedin, dm, email, cover] = await Promise.all([
    latestMessage(jobId, "LINKEDIN_CONNECTION"),
    latestMessage(jobId, "RECRUITER_DM"),
    latestMessage(jobId, "EMAIL"),
    prisma.coverLetter.findFirst({
      where: { jobId },
      orderBy: { createdAt: "desc" },
      select: { id: true, body: true, wordCount: true, approvedByUser: true, updatedAt: true, modelUsed: true },
    }),
  ]);

  const hasParsed = job.parsed?.data !== null && job.parsed?.data !== undefined;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link href={`/jobs/${jobId}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Back to job
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold tracking-tight md:text-3xl">Outreach</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            For {job.title} at {job.company}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <form action={generateMessagesAction}>
            <input type="hidden" name="jobId" value={jobId} />
            <button
              type="submit"
              disabled={!hasParsed}
              className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4" />
              {linkedin || dm || email ? "Re-generate messages" : "Generate messages"}
            </button>
          </form>
          <form action={generateCoverLetterAction}>
            <input type="hidden" name="jobId" value={jobId} />
            <button
              type="submit"
              disabled={!hasParsed}
              className="inline-flex items-center gap-2 rounded-md border bg-background px-4 py-2 text-sm font-medium hover:bg-secondary disabled:opacity-60"
            >
              <FileText className="h-4 w-4" />
              {cover ? "Re-generate letter" : "Generate cover letter"}
            </button>
          </form>
        </div>
      </header>

      {!hasParsed && (
        <div className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning/5 p-3 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          <span>Parse this job first — generation needs the structured JD.</span>
        </div>
      )}

      <section className="grid gap-4 lg:grid-cols-2">
        <MessageCard
          jobId={jobId}
          title="LinkedIn connection note"
          subtitle="≤ 300 characters"
          icon={<Linkedin className="h-4 w-4" />}
          message={linkedin}
          emptyHint="No connection note yet."
        />
        <MessageCard
          jobId={jobId}
          title="Recruiter DM"
          subtitle="Short and direct"
          icon={<MessageCircle className="h-4 w-4" />}
          message={dm}
          emptyHint="No DM drafted yet."
        />
      </section>

      <EmailCard jobId={jobId} message={email} />

      <CoverLetterCard jobId={jobId} cover={cover} />

      <p className="text-xs text-muted-foreground">
        India-friendly tone, no fabrication. Always re-read before sending.
      </p>
    </div>
  );
}

// ─── Server actions ──────────────────────────────────────────

async function generateMessagesAction(formData: FormData): Promise<void> {
  "use server";
  const userId = await requireUserId();
  const jobId  = String(formData.get("jobId") ?? "");
  if (!jobId) return;

  const [job, resume, user] = await Promise.all([
    prisma.job.findFirst({
      where: { id: jobId, userId },
      select: { id: true, parsed: { select: { data: true } } },
    }),
    prisma.resume.findFirst({
      where: { userId, isPrimary: true },
      select: { id: true, parsed: { select: { data: true } } },
    }),
    prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
  ]);
  if (!job?.parsed?.data || !resume?.parsed?.data) return;

  const pResume = ParsedResumeSchema.safeParse(resume.parsed.data);
  const pJob    = ParsedJobSchema.safeParse(job.parsed.data);
  if (!pResume.success || !pJob.success) return;

  const { generateRecruiterMessageWithOllama } = await import("@/lib/ai/ollamaService");
  const bundle = await generateRecruiterMessageWithOllama({
    parsedResume:  pResume.data,
    parsedJob:     pJob.data,
    candidateName: pResume.data.contact.fullName ?? user?.name ?? undefined,
  });

  // Hard-cap LinkedIn note at 300 chars (also enforced by schema, defense-in-depth).
  const linkedinBody = bundle.linkedinConnection.body.length > 300
    ? bundle.linkedinConnection.body.slice(0, 297) + "..."
    : bundle.linkedinConnection.body;

  await prisma.$transaction([
    prisma.generatedMessage.create({
      data: {
        userId, jobId, kind: "LINKEDIN_CONNECTION",
        body: linkedinBody, charCount: linkedinBody.length,
        modelUsed: FAST_MODEL,
      },
    }),
    prisma.generatedMessage.create({
      data: {
        userId, jobId, kind: "RECRUITER_DM",
        body: bundle.recruiterDm.body,
        charCount: bundle.recruiterDm.body.length,
        modelUsed: FAST_MODEL,
      },
    }),
    prisma.generatedMessage.create({
      data: {
        userId, jobId, kind: "EMAIL",
        subject: bundle.email.subject,
        body: bundle.email.body,
        charCount: bundle.email.body.length,
        modelUsed: FAST_MODEL,
      },
    }),
  ]);

  revalidatePath(`/messages/${jobId}`);
}

async function generateCoverLetterAction(formData: FormData): Promise<void> {
  "use server";
  const userId = await requireUserId();
  const jobId  = String(formData.get("jobId") ?? "");
  if (!jobId) return;

  const [job, resume, user] = await Promise.all([
    prisma.job.findFirst({
      where: { id: jobId, userId },
      select: { id: true, parsed: { select: { data: true } } },
    }),
    prisma.resume.findFirst({
      where: { userId, isPrimary: true },
      select: { id: true, parsed: { select: { data: true } } },
    }),
    prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
  ]);
  if (!job?.parsed?.data || !resume?.parsed?.data) return;

  const pResume = ParsedResumeSchema.safeParse(resume.parsed.data);
  const pJob    = ParsedJobSchema.safeParse(job.parsed.data);
  if (!pResume.success || !pJob.success) return;

  const { generateCoverLetterWithOllama } = await import("@/lib/ai/ollamaService");
  const result = await generateCoverLetterWithOllama({
    parsedResume:  pResume.data,
    parsedJob:     pJob.data,
    candidateName: pResume.data.contact.fullName ?? user?.name ?? undefined,
  });

  const trueWordCount = result.body.trim().split(/\s+/).filter(Boolean).length;
  await prisma.coverLetter.create({
    data: {
      userId, jobId,
      body: result.body,
      wordCount: trueWordCount,
      modelUsed: FAST_MODEL,
      approvedByUser: false,
    },
  });

  revalidatePath(`/messages/${jobId}`);
}

async function approveMessageAction(formData: FormData): Promise<void> {
  "use server";
  const userId = await requireUserId();
  const id     = String(formData.get("id") ?? "");
  const kind   = String(formData.get("kind") ?? "");           // "MESSAGE" | "COVER"
  const next   = String(formData.get("approve") ?? "false") === "true";
  const jobId  = String(formData.get("jobId") ?? "");
  if (!id || !kind) return;

  if (kind === "MESSAGE") {
    const owns = await prisma.generatedMessage.findFirst({ where: { id, userId }, select: { id: true } });
    if (!owns) return;
    await prisma.generatedMessage.update({ where: { id }, data: { approvedByUser: next } });
  } else if (kind === "COVER") {
    const owns = await prisma.coverLetter.findFirst({ where: { id, userId }, select: { id: true } });
    if (!owns) return;
    await prisma.coverLetter.update({ where: { id }, data: { approvedByUser: next } });
  }
  revalidatePath(`/messages/${jobId}`);
}

// ─── Subcomponents ───────────────────────────────────────────

interface BaseMessage {
  id: string;
  body: string;
  charCount: number;
  approvedByUser: boolean;
  modelUsed: string;
  createdAt: Date;
  subject?: string | null;
}

function MessageCard({
  jobId, title, subtitle, icon, message, emptyHint,
}: {
  jobId: string;
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  message: BaseMessage | null;
  emptyHint: string;
}) {
  return (
    <article className="rounded-xl border bg-card p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">{icon} {title}</h3>
        <span className="text-xs text-muted-foreground">{subtitle}</span>
      </div>

      {!message ? (
        <p className="mt-3 text-sm text-muted-foreground">{emptyHint}</p>
      ) : (
        <>
          <pre className="mt-3 whitespace-pre-wrap rounded-md bg-secondary/40 p-3 text-sm leading-relaxed">
{message.body}
          </pre>
          <ApprovalStrip
            id={message.id}
            kind="MESSAGE"
            approved={message.approvedByUser}
            jobId={jobId}
            extras={
              <>
                <CopyButton text={message.body} />
                <span className="text-xs text-muted-foreground">{message.charCount} chars</span>
              </>
            }
          />
        </>
      )}
    </article>
  );
}

function EmailCard({ jobId, message }: { jobId: string; message: BaseMessage | null }) {
  return (
    <article className="rounded-xl border bg-card p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><Mail className="h-4 w-4" /> Email</h3>
        <span className="text-xs text-muted-foreground">Subject + body</span>
      </div>

      {!message ? (
        <p className="mt-3 text-sm text-muted-foreground">No email drafted yet.</p>
      ) : (
        <>
          <div className="mt-3 space-y-3">
            {message.subject && (
              <div>
                <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Subject</div>
                <div className="mt-1 flex items-start justify-between gap-2 rounded-md bg-secondary/40 p-2 text-sm">
                  <span>{message.subject}</span>
                  <CopyButton text={message.subject} label="Copy subject" />
                </div>
              </div>
            )}
            <div>
              <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Body</div>
              <pre className="mt-1 whitespace-pre-wrap rounded-md bg-secondary/40 p-3 text-sm leading-relaxed">
{message.body}
              </pre>
            </div>
          </div>
          <ApprovalStrip
            id={message.id}
            kind="MESSAGE"
            approved={message.approvedByUser}
            jobId={jobId}
            extras={
              <>
                <CopyButton text={`${message.subject ? `Subject: ${message.subject}\n\n` : ""}${message.body}`} label="Copy all" />
                <span className="text-xs text-muted-foreground">{message.charCount} chars</span>
              </>
            }
          />
        </>
      )}
    </article>
  );
}

function CoverLetterCard({
  jobId, cover,
}: {
  jobId: string;
  cover: { id: string; body: string; wordCount: number; approvedByUser: boolean; modelUsed: string; updatedAt: Date } | null;
}) {
  return (
    <article className="rounded-xl border bg-card p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><FileText className="h-4 w-4" /> Cover letter</h3>
        <span className="text-xs text-muted-foreground">Target 250–300 words</span>
      </div>

      {!cover ? (
        <p className="mt-3 text-sm text-muted-foreground">No cover letter yet.</p>
      ) : (
        <>
          <pre className="mt-3 whitespace-pre-wrap rounded-md bg-secondary/40 p-4 text-sm leading-relaxed">
{cover.body}
          </pre>
          <ApprovalStrip
            id={cover.id}
            kind="COVER"
            approved={cover.approvedByUser}
            jobId={jobId}
            extras={
              <>
                <CopyButton text={cover.body} />
                <span className={cn(
                  "text-xs",
                  (cover.wordCount < 250 || cover.wordCount > 300) ? "text-warning" : "text-muted-foreground",
                )}>
                  {cover.wordCount} words
                  {(cover.wordCount < 250 || cover.wordCount > 300) && " — outside target"}
                </span>
              </>
            }
          />
        </>
      )}
    </article>
  );
}

function ApprovalStrip({
  id, kind, approved, jobId, extras,
}: {
  id: string;
  kind: "MESSAGE" | "COVER";
  approved: boolean;
  jobId: string;
  extras?: React.ReactNode;
}) {
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3">
      <div className="flex flex-wrap items-center gap-2">
        {extras}
      </div>
      <form action={approveMessageAction} className="flex items-center gap-2">
        <input type="hidden" name="id"    value={id} />
        <input type="hidden" name="kind"  value={kind} />
        <input type="hidden" name="approve" value={String(!approved)} />
        <input type="hidden" name="jobId" value={jobId} />
        <button
          type="submit"
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium",
            approved
              ? "border bg-background hover:bg-secondary"
              : "bg-primary text-primary-foreground hover:bg-primary/90",
          )}
        >
          {approved ? <RefreshCcw className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
          {approved ? "Unapprove" : "Approve"}
        </button>
      </form>
    </div>
  );
}

// ─── Helpers ─────────────────────────────────────────────────

async function latestMessage(jobId: string, kind: MessageKind): Promise<BaseMessage | null> {
  const m = await prisma.generatedMessage.findFirst({
    where: { jobId, kind },
    orderBy: { createdAt: "desc" },
    select: {
      id: true, body: true, subject: true, charCount: true,
      approvedByUser: true, modelUsed: true, createdAt: true,
    },
  });
  return m;
}
