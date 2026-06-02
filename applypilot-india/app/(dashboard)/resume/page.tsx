import Link from "next/link";
import {
  FileText,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Star,
} from "lucide-react";
import { prisma } from "@/lib/db/prisma";
import { requireUserId } from "@/lib/auth/session";
import { cn } from "@/lib/utils/cn";

export const dynamic = "force-dynamic";

export default async function ResumesPage() {
  const userId = await requireUserId();

  const resumes = await prisma.resume.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      fileName: true,
      mimeType: true,
      fileSize: true,
      isPrimary: true,
      createdAt: true,
      parsed: { select: { approvedByUser: true, updatedAt: true } },
    },
  });

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">Resumes</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {resumes.length === 0
              ? "No resumes yet"
              : `${resumes.length} uploaded`}
          </p>
        </div>
        <Link
          href="/resume/upload"
          className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          <Upload className="h-4 w-4" /> Upload new
        </Link>
      </header>

      {resumes.length === 0 ? (
        <EmptyState />
      ) : (
        <ul className="space-y-3">
          {resumes.map((r) => (
            <ResumeRow key={r.id} resume={r} />
          ))}
        </ul>
      )}
    </div>
  );
}

// ─── Subcomponents ────────────────────────────────────────────

type ResumeItem = {
  id: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  isPrimary: boolean;
  createdAt: Date;
  parsed: { approvedByUser: boolean; updatedAt: Date } | null;
};

function ResumeRow({ resume }: { resume: ResumeItem }) {
  const ext = resume.mimeType.includes("pdf") ? "PDF" : "DOCX";
  const kb = (resume.fileSize / 1024).toFixed(0);

  return (
    <li className="flex items-center justify-between gap-4 rounded-xl border bg-card px-5 py-4">
      <div className="flex min-w-0 items-center gap-3">
        <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/resume/${resume.id}`}
              className="truncate font-medium hover:underline"
            >
              {resume.fileName}
            </Link>
            {resume.isPrimary && (
              <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                <Star className="h-3 w-3" /> Primary
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {ext} · {kb} KB · uploaded {formatDate(resume.createdAt)}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-3">
        <StatusBadge parsed={resume.parsed} />
        <Link
          href={`/resume/${resume.id}`}
          className="rounded-md border bg-background px-3 py-1.5 text-xs font-medium hover:bg-secondary"
        >
          View
        </Link>
      </div>
    </li>
  );
}

function StatusBadge({ parsed }: { parsed: { approvedByUser: boolean } | null }) {
  if (!parsed) {
    return (
      <span className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
        "bg-warning/15 text-warning",
      )}>
        <Clock className="h-3.5 w-3.5" /> Unparsed
      </span>
    );
  }
  if (!parsed.approvedByUser) {
    return (
      <span className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
        "bg-warning/15 text-warning",
      )}>
        <AlertTriangle className="h-3.5 w-3.5" /> Awaiting approval
      </span>
    );
  }
  return (
    <span className={cn(
      "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
      "bg-success/15 text-success",
    )}>
      <CheckCircle2 className="h-3.5 w-3.5" /> Approved
    </span>
  );
}

function EmptyState() {
  return (
    <div className="rounded-xl border bg-card p-10 text-center">
      <FileText className="mx-auto h-8 w-8 text-muted-foreground" />
      <h2 className="mt-3 text-base font-semibold">No resumes yet</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Upload a PDF or DOCX and we&apos;ll extract a structured profile locally.
      </p>
      <Link
        href="/resume/upload"
        className="mt-4 inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
      >
        <Upload className="h-4 w-4" /> Upload your first resume
      </Link>
    </div>
  );
}

// ─── Helpers ─────────────────────────────────────────────────

function formatDate(d: Date): string {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric", month: "short", year: "numeric",
  }).format(d);
}
