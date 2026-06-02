import Link from "next/link";
import { revalidatePath } from "next/cache";
import {
  ClipboardList,
  Search,
  ExternalLink,
  Trash2,
  Calendar,
  AlertCircle,
} from "lucide-react";
import { Prisma, type ApplicationStatus } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { requireUserId } from "@/lib/auth/session";
import { cn } from "@/lib/utils/cn";
import {
  APPLICATION_STATUSES,
  APPLICATION_STATUS_LABEL,
  APPLICATION_STATUS_TONE,
  scoreBand,
  SCORE_BAND_TONE,
} from "@/lib/utils/constants";

interface PageProps {
  searchParams: Promise<{ status?: string; q?: string }>;
}

export const dynamic = "force-dynamic";

export default async function ApplicationsPage({ searchParams }: PageProps) {
  const userId = await requireUserId();
  const { status: statusParam, q } = await searchParams;

  const status = APPLICATION_STATUSES.includes(statusParam as ApplicationStatus)
    ? (statusParam as ApplicationStatus)
    : undefined;
  const query = q?.trim() || undefined;

  const where: Prisma.ApplicationWhereInput = {
    userId,
    ...(status ? { status } : {}),
    ...(query ? {
      job: {
        OR: [
          { company: { contains: query, mode: "insensitive" } },
          { title:   { contains: query, mode: "insensitive" } },
        ],
      },
    } : {}),
  };

  const [applications, totalAll, statusCounts] = await Promise.all([
    prisma.application.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      take: 100,
      select: {
        id: true, status: true, matchScore: true,
        appliedAt: true, followUpAt: true, notes: true,
        createdAt: true, updatedAt: true,
        job: { select: { id: true, company: true, title: true, location: true, jobUrl: true } },
        resumeVersion: { select: { id: true, label: true } },
      },
    }),
    prisma.application.count({ where: { userId } }),
    prisma.application.groupBy({
      by: ["status"],
      where: { userId },
      _count: { _all: true },
    }),
  ]);

  const counts = Object.fromEntries(APPLICATION_STATUSES.map(s => [s, 0])) as Record<ApplicationStatus, number>;
  for (const r of statusCounts) counts[r.status] = r._count._all;

  const today = startOfDayUtc(new Date());
  const overdueCount = applications.filter(
    (a) => a.followUpAt && a.followUpAt <= today && a.status !== "REJECTED" && a.status !== "OFFER",
  ).length;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">Applications</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {totalAll} total{overdueCount > 0 ? ` · ${overdueCount} follow-up${overdueCount === 1 ? "" : "s"} due` : ""}
          </p>
        </div>
        <Link
          href="/jobs/new"
          className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          + Add a job
        </Link>
      </header>

      {/* ─── Filters ────────────────────────────────────────── */}
      <div className="space-y-3">
        <form action="/applications" method="get" className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              name="q"
              defaultValue={query ?? ""}
              placeholder="Search company or title…"
              className="h-10 w-full rounded-md border border-input bg-background pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          {status && <input type="hidden" name="status" value={status} />}
          <button
            type="submit"
            className="rounded-md border bg-background px-3 text-sm font-medium hover:bg-secondary"
          >
            Search
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          <FilterPill label="All" count={totalAll} href={query ? `/applications?q=${encodeURIComponent(query)}` : "/applications"} active={!status} />
          {APPLICATION_STATUSES.map((s) => (
            <FilterPill
              key={s}
              label={APPLICATION_STATUS_LABEL[s]}
              count={counts[s]}
              href={`/applications?status=${s}${query ? `&q=${encodeURIComponent(query)}` : ""}`}
              active={status === s}
              tone={APPLICATION_STATUS_TONE[s]}
            />
          ))}
        </div>
      </div>

      {/* ─── Table ──────────────────────────────────────────── */}
      {applications.length === 0 ? (
        <EmptyState query={query} status={status} />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-secondary/40 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-3 text-left font-medium">Job</th>
                <th className="px-4 py-3 text-left font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Score</th>
                <th className="px-4 py-3 text-left font-medium">Applied</th>
                <th className="px-4 py-3 text-left font-medium">Follow-up</th>
                <th className="px-4 py-3 text-left font-medium">Resume</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y">
              {applications.map((a) => (
                <Row key={a.id} app={a} today={today} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ─── Server actions ──────────────────────────────────────────

async function updateStatusAction(formData: FormData): Promise<void> {
  "use server";
  const userId = await requireUserId();
  const id     = String(formData.get("id") ?? "");
  const next   = String(formData.get("status") ?? "") as ApplicationStatus;
  if (!id || !APPLICATION_STATUSES.includes(next)) return;

  const existing = await prisma.application.findFirst({
    where: { id, userId },
    select: { id: true, status: true, appliedAt: true },
  });
  if (!existing) return;

  // Auto-stamp appliedAt the first time we transition into APPLIED.
  const data: Prisma.ApplicationUpdateInput = { status: next };
  if (next === "APPLIED" && existing.status !== "APPLIED" && !existing.appliedAt) {
    data.appliedAt = new Date();
  }

  await prisma.application.update({ where: { id }, data });
  revalidatePath("/applications");
  revalidatePath("/dashboard");
}

async function updateApplicationDetailsAction(formData: FormData): Promise<void> {
  "use server";
  const userId       = await requireUserId();
  const id           = String(formData.get("id") ?? "");
  const followUpRaw  = String(formData.get("followUpAt") ?? "").trim();
  const notes        = String(formData.get("notes") ?? "").trim();
  if (!id) return;

  const owns = await prisma.application.findFirst({ where: { id, userId }, select: { id: true } });
  if (!owns) return;

  await prisma.application.update({
    where: { id },
    data: {
      followUpAt: followUpRaw ? new Date(followUpRaw) : null,
      notes:      notes || null,
    },
  });
  revalidatePath("/applications");
}

async function deleteApplicationAction(formData: FormData): Promise<void> {
  "use server";
  const userId = await requireUserId();
  const id     = String(formData.get("id") ?? "");
  if (!id) return;

  const owns = await prisma.application.findFirst({
    where: { id, userId },
    select: { id: true },
  });
  if (!owns) return;

  await prisma.application.delete({ where: { id } });
  revalidatePath("/applications");
  revalidatePath("/dashboard");
}

// ─── Subcomponents ───────────────────────────────────────────

type AppRow = Awaited<ReturnType<typeof prisma.application.findMany>>[number] & {
  job: { id: string; company: string; title: string; location: string | null; jobUrl: string | null };
  resumeVersion: { id: string; label: string } | null;
};

function Row({ app, today }: { app: AppRow; today: Date }) {
  const overdue = app.followUpAt
    && app.followUpAt <= today
    && app.status !== "REJECTED"
    && app.status !== "OFFER";

  return (
    <tr className="hover:bg-secondary/20">
      <td className="px-4 py-3">
        <Link href={`/jobs/${app.job.id}`} className="font-medium hover:underline">
          {app.job.title}
        </Link>
        <div className="text-xs text-muted-foreground">
          {app.job.company}{app.job.location ? ` · ${app.job.location}` : ""}
        </div>
      </td>

      <td className="px-4 py-3">
        <details className="relative inline-block">
          <summary className={cn(
            "inline-flex cursor-pointer list-none items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
            APPLICATION_STATUS_TONE[app.status],
          )}>
            {APPLICATION_STATUS_LABEL[app.status]}
            <span aria-hidden>▾</span>
          </summary>
          <form
            action={updateStatusAction}
            className="absolute left-0 top-full z-10 mt-1 w-44 rounded-md border bg-popover p-1 shadow-md"
          >
            <input type="hidden" name="id" value={app.id} />
            {APPLICATION_STATUSES.map((s) => (
              <button
                key={s}
                type="submit"
                name="status"
                value={s}
                disabled={s === app.status}
                className={cn(
                  "block w-full rounded px-2 py-1 text-left text-xs hover:bg-secondary",
                  s === app.status && "cursor-default opacity-50",
                )}
              >
                {APPLICATION_STATUS_LABEL[s]}
              </button>
            ))}
          </form>
        </details>
      </td>

      <td className="px-4 py-3 text-right">
        {app.matchScore != null ? (
          <span className={cn("text-sm font-semibold tabular-nums", SCORE_BAND_TONE[scoreBand(app.matchScore)])}>
            {app.matchScore}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        )}
      </td>

      <td className="px-4 py-3 text-xs text-muted-foreground">
        {app.appliedAt ? formatDate(app.appliedAt) : "—"}
      </td>

      <td className="px-4 py-3 text-xs">
        <details className="relative">
          <summary className="list-none cursor-pointer">
            {app.followUpAt ? (
              <span className={cn(
                "inline-flex items-center gap-1",
                overdue ? "font-medium text-destructive" : "text-muted-foreground",
              )}>
                {overdue && <AlertCircle className="h-3.5 w-3.5" />}
                <Calendar className="h-3 w-3" />
                {formatDate(app.followUpAt)}
                <span aria-hidden className="ml-0.5 opacity-60">▾</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
                <Calendar className="h-3 w-3" /> Set <span aria-hidden className="opacity-60">▾</span>
              </span>
            )}
          </summary>
          <form
            action={updateApplicationDetailsAction}
            className="absolute left-0 top-full z-10 mt-1 w-60 space-y-2 rounded-md border bg-popover p-3 shadow-md"
          >
            <input type="hidden" name="id" value={app.id} />
            <div>
              <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                Follow-up date
              </label>
              <input
                type="date"
                name="followUpAt"
                defaultValue={app.followUpAt ? toDateInput(app.followUpAt) : ""}
                className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                Notes
              </label>
              <textarea
                name="notes"
                defaultValue={app.notes ?? ""}
                rows={3}
                placeholder="Recruiter name, salary discussed…"
                className="w-full resize-none rounded-md border border-input bg-background px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-md bg-primary px-2 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
            >
              Save
            </button>
          </form>
        </details>
      </td>

      <td className="px-4 py-3 text-xs">
        {app.resumeVersion ? (
          <Link href={`/resume-builder/${app.resumeVersion.id}`} className="truncate text-primary hover:underline">
            {app.resumeVersion.label}
          </Link>
        ) : (
          <span className="text-muted-foreground">Default</span>
        )}
      </td>

      <td className="px-4 py-3">
        <div className="flex items-center justify-end gap-1">
          {app.job.jobUrl && (
            <a
              href={app.job.jobUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-md p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
              title="Open job posting"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
          <form action={deleteApplicationAction}>
            <input type="hidden" name="id" value={app.id} />
            <button
              type="submit"
              className="rounded-md p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              title="Remove from tracker"
              aria-label="Remove from tracker"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      </td>
    </tr>
  );
}

function FilterPill({
  label, count, href, active, tone,
}: {
  label: string;
  count: number;
  href: string;
  active: boolean;
  tone?: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium",
        active ? "border-primary bg-primary/10 text-primary" : "border-input bg-background hover:bg-secondary",
        !active && tone,
      )}
    >
      {label}
      <span className={cn("rounded-full px-1.5 text-[10px]", active ? "bg-primary/20" : "bg-secondary")}>
        {count}
      </span>
    </Link>
  );
}

function EmptyState({ query, status }: { query?: string; status?: ApplicationStatus }) {
  if (query || status) {
    return (
      <div className="rounded-xl border bg-card p-10 text-center text-sm text-muted-foreground">
        No applications match these filters.
        <div className="mt-3">
          <Link href="/applications" className="text-primary hover:underline">Clear filters</Link>
        </div>
      </div>
    );
  }
  return (
    <div className="rounded-xl border bg-card p-10 text-center">
      <ClipboardList className="mx-auto h-8 w-8 text-muted-foreground" />
      <h2 className="mt-3 text-base font-semibold">No applications yet</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Save a job from a match analysis to start tracking.
      </p>
      <Link
        href="/jobs/new"
        className="mt-4 inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
      >
        Add your first job
      </Link>
    </div>
  );
}

// ─── Pure helpers ────────────────────────────────────────────

function formatDate(d: Date): string {
  return new Intl.DateTimeFormat("en-IN", { day:"numeric", month:"short", year:"numeric" }).format(d);
}

function startOfDayUtc(d: Date): Date {
  const x = new Date(d);
  x.setUTCHours(0, 0, 0, 0);
  return x;
}

function toDateInput(d: Date): string {
  return d.toISOString().slice(0, 10);
}
