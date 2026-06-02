"use client";

import { useState, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Upload,
  FileText,
  Loader2,
  AlertCircle,
  CheckCircle2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils/cn";
import {
  validateResumeFile,
  type FileValidationResult,
} from "@/lib/utils/validators";
import {
  ALLOWED_RESUME_EXTENSIONS,
  MAX_RESUME_MB,
} from "@/lib/utils/constants";

type Stage = "idle" | "uploading" | "parsing" | "error";

interface UploadedMeta {
  resumeId: string;
  fileName: string;
  pageCount?: number;
  charCount: number;
  warnings: string[];
}

export default function ResumeUploadPage() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);

  const [stage, setStage] = useState<Stage>("idle");
  const [error, setError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [setPrimary, setSetPrimary] = useState(true);
  const [meta, setMeta] = useState<UploadedMeta | null>(null);

  const handleFile = useCallback(
    async (file: File) => {
      setError(null);

      const v: FileValidationResult = validateResumeFile(file);
      if (!v.ok) {
        setError(v.error ?? "Invalid file.");
        setStage("error");
        return;
      }

      setStage("uploading");

      const form = new FormData();
      form.append("file", file);
      form.append("primary", String(setPrimary));

      try {
        const res = await fetch("/api/resume/upload", { method: "POST", body: form });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setError(data.error ?? "Upload failed.");
          setStage("error");
          return;
        }
        const data = await res.json();
        const uploaded: UploadedMeta = {
          resumeId:  data.resume.id,
          fileName:  data.resume.fileName,
          pageCount: data.extraction?.pageCount,
          charCount: data.extraction?.charCount ?? 0,
          warnings:  data.extraction?.warnings ?? [],
        };
        setMeta(uploaded);

        // Kick off parsing immediately so the user lands on a populated detail page.
        setStage("parsing");
        const parseRes = await fetch("/api/resume/parse", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ resumeId: uploaded.resumeId }),
        });

        if (!parseRes.ok) {
          // Upload succeeded but parsing failed — let user open detail page to retry.
          toast.warning("Upload saved. Parsing failed — you can retry on the next screen.");
          router.push(`/resume/${uploaded.resumeId}`);
          return;
        }

        toast.success("Resume uploaded and parsed.");
        router.push(`/resume/${uploaded.resumeId}`);
        router.refresh();
      } catch {
        setError("Network error. Please try again.");
        setStage("error");
      }
    },
    [router, setPrimary],
  );

  const onDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  };

  const onChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void handleFile(file);
  };

  const reset = () => {
    setStage("idle");
    setError(null);
    setMeta(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  const isBusy = stage === "uploading" || stage === "parsing";

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">Upload your resume</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          PDF or DOCX, up to {MAX_RESUME_MB}MB. We&apos;ll extract the text locally and parse it
          into a structured profile you can review.
        </p>
      </header>

      <label
        htmlFor="resume-file"
        onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
        onDragLeave={() => setDragActive(false)}
        onDrop={onDrop}
        className={cn(
          "flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed bg-card px-6 py-14 text-center transition-colors",
          dragActive ? "border-primary bg-primary/5" : "border-input",
          isBusy && "pointer-events-none opacity-70",
        )}
      >
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
          {isBusy ? <Loader2 className="h-6 w-6 animate-spin" /> : <Upload className="h-6 w-6" />}
        </div>
        <div>
          <p className="text-sm font-medium">
            {stage === "uploading" && "Uploading…"}
            {stage === "parsing"   && "Parsing your resume with Ollama…"}
            {stage === "idle"      && "Drag & drop or click to select"}
            {stage === "error"     && "Something went wrong"}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Accepted: {ALLOWED_RESUME_EXTENSIONS.join(", ")}
          </p>
        </div>
        <input
          ref={inputRef}
          id="resume-file"
          type="file"
          accept={ALLOWED_RESUME_EXTENSIONS.join(",")}
          onChange={onChange}
          className="sr-only"
          disabled={isBusy}
        />
      </label>

      <label className="flex items-start gap-3 rounded-md border bg-card p-3 text-sm">
        <input
          type="checkbox"
          checked={setPrimary}
          onChange={(e) => setSetPrimary(e.target.checked)}
          disabled={isBusy}
          className="mt-0.5 h-4 w-4 rounded border-input text-primary focus:ring-2 focus:ring-ring"
        />
        <div>
          <div className="font-medium">Use as primary resume</div>
          <p className="text-xs text-muted-foreground">
            The primary resume is used for default match scoring and recommendations.
          </p>
        </div>
      </label>

      {error && (
        <div className="flex items-start justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button onClick={reset} aria-label="Dismiss" className="text-destructive/80 hover:text-destructive">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {meta && stage === "parsing" && (
        <div className="flex items-start gap-2 rounded-md border bg-card p-3 text-sm">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
          <div className="flex-1">
            <div className="font-medium">Uploaded — parsing now</div>
            <p className="text-xs text-muted-foreground">
              {meta.fileName}{meta.pageCount ? ` · ${meta.pageCount} pages` : ""} · {meta.charCount.toLocaleString()} chars
            </p>
            {meta.warnings.length > 0 && (
              <ul className="mt-2 space-y-1 text-xs text-warning">
                {meta.warnings.map((w, i) => (
                  <li key={i}>· {w}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <div className="rounded-md border bg-secondary/30 p-4 text-xs text-muted-foreground">
        <div className="mb-1 flex items-center gap-1.5 font-medium text-foreground">
          <FileText className="h-3.5 w-3.5" /> Tips for best results
        </div>
        <ul className="list-inside list-disc space-y-0.5">
          <li>Use a text-based PDF (image-only PDFs cannot be parsed).</li>
          <li>Avoid columns, icons, and tables — they confuse ATS systems too.</li>
          <li>Include dates as &quot;Jan 2022 – Present&quot; or &quot;2022 – 2024&quot;.</li>
        </ul>
      </div>

      <Link href="/dashboard" className="inline-block text-sm text-muted-foreground hover:text-foreground">
        ← Back to dashboard
      </Link>
    </div>
  );
}
