import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  RefreshCcw,
  AlertTriangle,
} from "lucide-react";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db/prisma";
import { requireUserId } from "@/lib/auth/session";
import { ParsedResumeSchema, type ParsedResume } from "@/lib/ai/schemas";
import { parseResumeWithOllama } from "@/lib/ai/ollamaService";
import { embedAndStoreResume } from "@/lib/ai/embeddings";
import { cn } from "@/lib/utils/cn";
import { ResumeProfileEditor } from "./editor";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function ResumeDetailPage({ params }: PageProps) {
  const userId = await requireUserId();
  const { id } = await params;

  const resume = await prisma.resume.findFirst({
    where: { id, userId },
    select: {
      id: true,
      fileName: true,
      mimeType: true,
      fileSize: true,
      isPrimary: true,
      createdAt: true,
      rawText: true,
      parsed: {
        select: { id: true, data: true, modelUsed: true, approvedByUser: true, updatedAt: true },
      },
    },
  });

  if (!resume) notFound();

  const parsed = resume.parsed
    ? safeParse(resume.parsed.data)
    : null;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link href="/dashboard" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Back to dashboard
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold tracking-tight md:text-3xl">
            {resume.fileName}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {(resume.fileSize / 1024).toFixed(0)} KB ·
            {" "}{resume.mimeType.split("/").pop()?.toUpperCase()}
            {resume.isPrimary && " · Primary"}
            {" · uploaded "}{formatDate(resume.createdAt)}
          </p>
        </div>
        <StatusPill resume={resume} />
      </header>

      {/* ─── Parse / approve actions ─────────────────────────── */}
      <section className="rounded-xl border bg-card p-5">
        {!resume.parsed && (
          <UnparsedActions resumeId={resume.id} />
        )}
        {resume.parsed && parsed && (
          <ResumeProfileEditor
            resumeId={resume.id}
            initialData={parsed}
            approved={resume.parsed.approvedByUser}
            modelUsed={resume.parsed.modelUsed}
            updatedAt={resume.parsed.updatedAt}
          />
        )}
        {resume.parsed && !parsed && (
          <div className="flex items-center gap-2 text-sm text-destructive">
            <AlertTriangle className="h-4 w-4" />
            Parsed data is invalid. Re-parse to fix.
            <ReparseForm resumeId={resume.id} />
          </div>
        )}
      </section>

      {/* ─── Raw text preview ───────────────────────────────── */}
      <details className="rounded-xl border bg-card">
        <summary className="cursor-pointer px-5 py-3 text-sm font-medium">
          Extracted text ({resume.rawText.length.toLocaleString()} chars)
        </summary>
        <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-b-xl border-t bg-secondary/30 px-5 py-3 text-xs text-muted-foreground">
{resume.rawText}
        </pre>
      </details>
    </div>
  );
}

// ─── Status pill (server) ────────────────────────────────────

function StatusPill({ resume }: {
  resume: { parsed: { approvedByUser: boolean } | null };
}) {
  if (!resume.parsed) {
    return (
      <Badge tone="warning" icon={<Clock className="h-3.5 w-3.5" />} text="Unparsed" />
    );
  }
  if (!resume.parsed.approvedByUser) {
    return (
      <Badge tone="warning" icon={<AlertTriangle className="h-3.5 w-3.5" />} text="Awaiting approval" />
    );
  }
  return (
    <Badge tone="success" icon={<CheckCircle2 className="h-3.5 w-3.5" />} text="Approved" />
  );
}

function Badge({ tone, icon, text }: { tone: "success" | "warning"; icon: React.ReactNode; text: string }) {
  return (
    <span className={cn(
      "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium",
      tone === "success" ? "bg-success/15 text-success" : "bg-warning/15 text-warning",
    )}>
      {icon} {text}
    </span>
  );
}

// ─── Server actions ──────────────────────────────────────────

async function parseResumeAction(formData: FormData): Promise<void> {
  "use server";
  const userId = await requireUserId();
  const resumeId = String(formData.get("resumeId") ?? "");
  if (!resumeId) return;

  const resume = await prisma.resume.findFirst({
    where: { id: resumeId, userId },
    select: { id: true, rawText: true },
  });
  if (!resume?.rawText) return;

  // ── DEBUG: check what text is sent and what comes back ──
  console.log("=== RAW TEXT SENT TO OLLAMA ===");
  console.log(resume.rawText.slice(0, 500));

  const parsed = await parseResumeWithOllama(resume.rawText);

  console.log("=== OLLAMA RETURNED ===");
  console.log(JSON.stringify(parsed, null, 2));
  // ── END DEBUG ──

  await prisma.parsedResumeProfile.upsert({
    where: { resumeId },
    update: { data: parsed, approvedByUser: false, modelUsed: process.env.OLLAMA_MAIN_MODEL ?? "qwen3:14b" },
    create: { resumeId, data: parsed, modelUsed: process.env.OLLAMA_MAIN_MODEL ?? "qwen3:14b" },
  });

  try { await embedAndStoreResume({ userId, resumeId, parsed }); } catch { /* non-fatal */ }

  revalidatePath(`/resume/${resumeId}`);
  redirect(`/resume/${resumeId}`);
}

function UnparsedActions({ resumeId }: { resumeId: string }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-sm text-muted-foreground">
        This resume hasn&apos;t been parsed yet. Run the parser to extract a structured profile.
      </p>
      <form action={parseResumeAction}>
        <input type="hidden" name="resumeId" value={resumeId} />
        <button
          type="submit"
          className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          <RefreshCcw className="h-4 w-4" /> Parse resume
        </button>
      </form>
    </div>
  );
}

function ReparseForm({ resumeId }: { resumeId: string }) {
  return (
    <form action={parseResumeAction}>
      <input type="hidden" name="resumeId" value={resumeId} />
      <button type="submit" className="ml-2 underline">Re-parse</button>
    </form>
  );
}

// ─── Helpers ─────────────────────────────────────────────────

function safeParse(data: unknown): ParsedResume | null {
  const r = ParsedResumeSchema.safeParse(data);
  return r.success ? r.data : null;
}

function formatDate(d: Date): string {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric", month: "short", year: "numeric",
  }).format(d);
}