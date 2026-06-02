"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Briefcase, ArrowLeft, Loader2, Sparkles, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils/cn";
import { isValidHttpUrl, isBlank, clampLen } from "@/lib/utils/validators";
import { INDIA_TIER_1_CITIES } from "@/lib/utils/constants";

type Stage = "idle" | "creating" | "analyzing" | "error";

const RAW_MIN = 50;
const RAW_MAX = 30_000;

export default function NewJobPage() {
  const router = useRouter();
  const [company, setCompany]                 = useState("");
  const [title, setTitle]                     = useState("");
  const [location, setLocation]               = useState("");
  const [jobUrl, setJobUrl]                   = useState("");
  const [rawDescription, setRawDescription]   = useState("");
  const [stage, setStage]                     = useState<Stage>("idle");
  const [error, setError]                     = useState<string | null>(null);
  const [fieldErrors, setFieldErrors]         = useState<Record<string, string>>({});

  const charsLeft = RAW_MAX - rawDescription.length;
  const wordCount = rawDescription.trim() ? rawDescription.trim().split(/\s+/).length : 0;
  const isBusy = stage === "creating" || stage === "analyzing";

  const canSubmit = !isBusy
    && !isBlank(company)
    && !isBlank(title)
    && rawDescription.trim().length >= RAW_MIN;

  function validate(): boolean {
    const errs: Record<string, string> = {};
    if (isBlank(company)) errs.company = "Company is required.";
    if (isBlank(title))   errs.title   = "Job title is required.";
    if (rawDescription.trim().length < RAW_MIN) {
      errs.rawDescription = `Paste at least ${RAW_MIN} characters of the job description.`;
    }
    if (jobUrl.trim() && !isValidHttpUrl(jobUrl.trim())) {
      errs.jobUrl = "Enter a valid http(s) URL.";
    }
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!validate()) return;

    setStage("creating");
    try {
      // 1. Create the job row.
      const createRes = await fetch("/api/jobs/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          company:        company.trim(),
          title:          title.trim(),
          location:       location.trim() || undefined,
          jobUrl:         jobUrl.trim()   || undefined,
          rawDescription: rawDescription.trim(),
        }),
      });

      if (!createRes.ok) {
        const data = await createRes.json().catch(() => ({}));
        setError(data.error ?? "Failed to save the job.");
        setStage("error");
        return;
      }
      const { job } = await createRes.json();

      // 2. Run the analyze pipeline (parse JD + score against primary resume).
      setStage("analyzing");
      const analyzeRes = await fetch("/api/jobs/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId: job.id }),
      });

      if (!analyzeRes.ok) {
        const data = await analyzeRes.json().catch(() => ({}));
        // 409 = preconditions not met (no parsed resume).
        if (analyzeRes.status === 409) {
          toast.info("Job saved. Upload and approve a resume to see your match score.");
          router.push(`/jobs/${job.id}`);
          return;
        }
        toast.warning(`Job saved. Analysis failed: ${data.error ?? "unknown error"}`);
        router.push(`/jobs/${job.id}`);
        return;
      }

      toast.success("Job analyzed.");
      router.push(`/match/${job.id}`);
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
      setStage("error");
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/dashboard" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Back to dashboard
      </Link>

      <header>
        <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">Paste a job description</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          We&apos;ll parse it, score it against your primary resume, and surface the keyword gaps.
        </p>
      </header>

      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Company" htmlFor="company" error={fieldErrors.company} required>
            <input
              id="company"
              value={company}
              onChange={(e) => setCompany(clampLen(e.target.value, 200))}
              className={inputClass(!!fieldErrors.company)}
              placeholder="Acme Technologies"
              maxLength={200}
              disabled={isBusy}
            />
          </Field>
          <Field label="Job title" htmlFor="title" error={fieldErrors.title} required>
            <input
              id="title"
              value={title}
              onChange={(e) => setTitle(clampLen(e.target.value, 200))}
              className={inputClass(!!fieldErrors.title)}
              placeholder="Senior Backend Engineer"
              maxLength={200}
              disabled={isBusy}
            />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Location" htmlFor="location" hint="Optional">
            <input
              id="location"
              value={location}
              onChange={(e) => setLocation(clampLen(e.target.value, 200))}
              className={inputClass()}
              list="india-cities"
              placeholder="Bengaluru / Remote"
              maxLength={200}
              disabled={isBusy}
            />
            <datalist id="india-cities">
              {INDIA_TIER_1_CITIES.map((c) => <option key={c} value={c} />)}
            </datalist>
          </Field>
          <Field label="Job link" htmlFor="jobUrl" hint="Optional" error={fieldErrors.jobUrl}>
            <input
              id="jobUrl"
              type="url"
              value={jobUrl}
              onChange={(e) => setJobUrl(e.target.value)}
              className={inputClass(!!fieldErrors.jobUrl)}
              placeholder="https://…"
              maxLength={2000}
              disabled={isBusy}
            />
          </Field>
        </div>

        <Field
          label="Job description"
          htmlFor="rawDescription"
          required
          error={fieldErrors.rawDescription}
          hint={`${wordCount} words · ${charsLeft.toLocaleString()} chars left`}
        >
          <textarea
            id="rawDescription"
            value={rawDescription}
            onChange={(e) => setRawDescription(clampLen(e.target.value, RAW_MAX))}
            rows={14}
            className={cn(
              inputClass(!!fieldErrors.rawDescription),
              "min-h-[280px] font-mono text-[13px] leading-relaxed",
            )}
            placeholder="Paste the full job description here — responsibilities, requirements, must-haves, nice-to-haves."
            disabled={isBusy}
          />
        </Field>

        {error && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <p className="text-xs text-muted-foreground">
            <Briefcase className="mr-1 inline h-3.5 w-3.5" />
            We never call out to LinkedIn or Naukri — your data stays local.
          </p>
          <button
            type="submit"
            disabled={!canSubmit}
            className={cn(
              "inline-flex h-10 items-center gap-2 rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors",
              "hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60",
            )}
          >
            {isBusy
              ? <><Loader2 className="h-4 w-4 animate-spin" /> {stage === "creating" ? "Saving…" : "Analyzing…"}</>
              : <><Sparkles className="h-4 w-4" /> Score this job</>}
          </button>
        </div>
      </form>
    </div>
  );
}

// ─── Local primitives ────────────────────────────────────────

function Field({
  label, htmlFor, hint, error, required, children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between">
        <label htmlFor={htmlFor} className="text-sm font-medium">
          {label}{required && <span className="ml-0.5 text-destructive">*</span>}
        </label>
        {hint && !error && <span className="text-xs text-muted-foreground">{hint}</span>}
      </div>
      {children}
      {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
    </div>
  );
}

function inputClass(hasError = false): string {
  return cn(
    "flex w-full rounded-md border bg-background px-3 py-2 text-sm",
    "placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring",
    "disabled:cursor-not-allowed disabled:opacity-50",
    hasError ? "border-destructive" : "border-input",
  );
}
