"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, RefreshCcw, Save, Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { ParsedResume } from "@/lib/ai/schemas";
import { cn } from "@/lib/utils/cn";
import { saveProfileAction, reparseProfileAction } from "./actions";

interface Props {
  resumeId: string;
  initialData: ParsedResume;
  approved: boolean;
  modelUsed: string;
  updatedAt: Date;
}

export function ResumeProfileEditor({
  resumeId,
  initialData,
  approved,
  modelUsed,
  updatedAt,
}: Props) {
  const router = useRouter();
  const [data, setData] = useState<ParsedResume>(initialData);
  const [savePending, startSave] = useTransition();
  const [reparsePending, startReparse] = useTransition();
  const dirty = data !== initialData;

  function setSummary(v: string)         { setData(d => ({ ...d, summary: v })); }
  function setSkills(v: string[])        { setData(d => ({ ...d, skills: v })); }
  function setTools(v: string[])         { setData(d => ({ ...d, tools: v })); }
  function setAchievements(v: string[])  { setData(d => ({ ...d, achievements: v })); }

  async function save(approve: boolean) {
    startSave(async () => {
      const res = await saveProfileAction(resumeId, data, approve);
      if (!res.ok) {
        toast.error(res.error ?? "Failed to save profile.");
        return;
      }
      toast.success(approve ? "Profile approved." : "Profile saved.");
      router.refresh();
    });
  }

  async function reparse() {
    startReparse(async () => {
      const res = await reparseProfileAction(resumeId);
      if (!res.ok) {
        toast.error(res.error ?? "Re-parse failed.");
        return;
      }
      toast.success("Re-parsed. Review the new profile.");
      router.refresh();
    });
  }

  const busy = savePending || reparsePending;

  return (
    <div className="space-y-6">
      {/* ─── Status bar ─────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
        <span>
          Parsed by <span className="font-mono">{modelUsed}</span> ·
          {" "}{new Intl.DateTimeFormat("en-IN", { day:"numeric", month:"short", year:"numeric", hour:"numeric", minute:"2-digit" }).format(new Date(updatedAt))}
          {approved && <span className="ml-2 inline-flex items-center gap-1 text-success"><CheckCircle2 className="h-3 w-3" /> Approved</span>}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={reparse}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 text-xs font-medium hover:bg-secondary disabled:opacity-60"
          >
            {reparsePending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCcw className="h-3.5 w-3.5" />}
            Re-parse
          </button>
          <button
            type="button"
            onClick={() => save(false)}
            disabled={busy || !dirty}
            className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 text-xs font-medium hover:bg-secondary disabled:opacity-60"
          >
            {savePending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Save draft
          </button>
          <button
            type="button"
            onClick={() => save(true)}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {approved ? "Re-approve" : "Approve & save"}
          </button>
        </div>
      </div>

      {/* ─── Contact (read-only) ────────────────────────────── */}
      <Section title="Contact">
        <Grid>
          <Read label="Name"     value={data.contact.fullName} />
          <Read label="Email"    value={data.contact.email} />
          <Read label="Phone"    value={data.contact.phone} />
          <Read label="Location" value={data.contact.location} />
          <Read label="LinkedIn" value={data.contact.linkedin} />
          <Read label="GitHub"   value={data.contact.github} />
        </Grid>
      </Section>

      {/* ─── Editable: summary ──────────────────────────────── */}
      <Section title="Professional summary">
        <textarea
          value={data.summary ?? ""}
          onChange={(e) => setSummary(e.target.value)}
          rows={4}
          maxLength={1200}
          placeholder="A short, factual summary of who you are and what you do."
          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
        />
      </Section>

      {/* ─── Editable: skills ───────────────────────────────── */}
      <Section title="Skills" hint="Comma-separated. Only include skills you can demonstrate.">
        <TagInput value={data.skills} onChange={setSkills} placeholder="e.g. Python, SQL, Kubernetes" />
      </Section>

      <Section title="Tools & technologies">
        <TagInput value={data.tools} onChange={setTools} placeholder="e.g. Postgres, Docker, AWS" />
      </Section>

      {/* ─── Read-only: experience ──────────────────────────── */}
      <Section title="Work experience" hint={`${data.workExperience.length} role${data.workExperience.length === 1 ? "" : "s"} parsed`}>
        {data.workExperience.length === 0 ? (
          <Empty text="No work experience parsed." />
        ) : (
          <ul className="space-y-4">
            {data.workExperience.map((w, i) => (
              <li key={i} className="rounded-md border bg-secondary/30 p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="font-medium">{w.title} · {w.company}</div>
                  <div className="text-xs text-muted-foreground">
                    {w.range.start ?? "?"} – {w.range.current ? "Present" : (w.range.end ?? "?")}
                    {w.location ? ` · ${w.location}` : ""}
                  </div>
                </div>
                {w.bullets.length > 0 && (
                  <ul className="mt-2 list-inside list-disc space-y-0.5 text-sm">
                    {w.bullets.map((b, j) => <li key={j}>{b}</li>)}
                  </ul>
                )}
                {w.technologies.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {w.technologies.map(t => <Pill key={t} text={t} />)}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {/* ─── Read-only: projects ────────────────────────────── */}
      {data.projects.length > 0 && (
        <Section title="Projects">
          <ul className="space-y-3">
            {data.projects.map((p, i) => (
              <li key={i} className="rounded-md border bg-secondary/30 p-3">
                <div className="font-medium">{p.name}</div>
                {p.description && <p className="mt-1 text-sm">{p.description}</p>}
                {p.technologies.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {p.technologies.map(t => <Pill key={t} text={t} />)}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {/* ─── Read-only: education ───────────────────────────── */}
      {data.education.length > 0 && (
        <Section title="Education">
          <ul className="space-y-2">
            {data.education.map((e, i) => (
              <li key={i} className="rounded-md border bg-secondary/30 p-3 text-sm">
                <div className="font-medium">{e.institution}</div>
                <div className="text-muted-foreground">
                  {[e.degree, e.field].filter(Boolean).join(" · ")}
                  {e.range.start || e.range.end ? ` · ${e.range.start ?? "?"}–${e.range.end ?? "?"}` : ""}
                  {e.grade ? ` · ${e.grade}` : ""}
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {/* ─── Read-only: certifications ──────────────────────── */}
      {data.certifications.length > 0 && (
        <Section title="Certifications">
          <ul className="flex flex-wrap gap-2 text-sm">
            {data.certifications.map((c, i) => (
              <li key={i} className="rounded-md border bg-secondary/30 px-3 py-1.5">
                {c.name}{c.issuer ? ` — ${c.issuer}` : ""}{c.year ? ` (${c.year})` : ""}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {/* ─── Editable: achievements ─────────────────────────── */}
      <Section title="Achievements">
        <TagInput
          value={data.achievements}
          onChange={setAchievements}
          placeholder="e.g. Reduced p99 latency by 40%"
          multiline
        />
      </Section>
    </div>
  );
}

// ─── Local primitives ────────────────────────────────────────

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-3 sm:grid-cols-2">{children}</div>;
}

function Read({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="rounded-md border bg-secondary/30 p-3 text-sm">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={cn("mt-0.5 truncate", !value && "text-muted-foreground/70")}>
        {value || "—"}
      </div>
    </div>
  );
}

function Pill({ text }: { text: string }) {
  return <span className="rounded-full bg-background px-2 py-0.5 text-xs">{text}</span>;
}

function Empty({ text }: { text: string }) {
  return <p className="text-sm text-muted-foreground">{text}</p>;
}

function TagInput({
  value, onChange, placeholder, multiline,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  multiline?: boolean;
}) {
  const [draft, setDraft] = useState("");

  function commit() {
    const items = draft.split(/[,\n]/).map(s => s.trim()).filter(Boolean);
    if (!items.length) return;
    const merged = [...value];
    for (const it of items) if (!merged.includes(it)) merged.push(it);
    onChange(merged);
    setDraft("");
  }

  function remove(i: number) {
    onChange(value.filter((_, idx) => idx !== i));
  }

  return (
    <div className="rounded-md border border-input bg-background p-2">
      <div className="flex flex-wrap gap-1.5">
        {value.map((v, i) => (
          <span key={`${v}-${i}`} className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-xs">
            {v}
            <button
              type="button"
              onClick={() => remove(i)}
              className="text-muted-foreground hover:text-destructive"
              aria-label={`Remove ${v}`}
            >
              ×
            </button>
          </span>
        ))}
      </div>
      {multiline ? (
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          rows={2}
          placeholder={placeholder}
          className="mt-2 w-full resize-none bg-transparent text-sm focus:outline-none"
        />
      ) : (
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              commit();
            }
          }}
          onBlur={commit}
          placeholder={placeholder}
          className="mt-2 w-full bg-transparent text-sm focus:outline-none"
        />
      )}
    </div>
  );
}
