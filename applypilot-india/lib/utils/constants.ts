// Shared, UI-facing constants. Kept separate from Zod schemas (which live in
// /lib/ai/schemas.ts) and Prisma enums (which live in the schema).

import type { ApplicationStatus, MessageKind } from "@prisma/client";

// ─── App ─────────────────────────────────────────────────────

export const APP_NAME = "ApplyPilot India";

// ─── Resume upload limits (mirror .env defaults) ─────────────

export const MAX_RESUME_MB = 5;
export const MAX_RESUME_BYTES = MAX_RESUME_MB * 1024 * 1024;
export const ALLOWED_RESUME_MIME = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
] as const;
export const ALLOWED_RESUME_EXTENSIONS = [".pdf", ".docx"] as const;

// ─── Application status (UI metadata) ────────────────────────

export const APPLICATION_STATUSES: ApplicationStatus[] = [
  "SAVED",
  "READY_TO_APPLY",
  "APPLIED",
  "RECRUITER_CONTACTED",
  "INTERVIEW",
  "REJECTED",
  "OFFER",
];

export const APPLICATION_STATUS_LABEL: Record<ApplicationStatus, string> = {
  SAVED:               "Saved",
  READY_TO_APPLY:      "Ready to Apply",
  APPLIED:             "Applied",
  RECRUITER_CONTACTED: "Recruiter Contacted",
  INTERVIEW:           "Interview",
  REJECTED:            "Rejected",
  OFFER:               "Offer",
};

// Tailwind utility classes per status — used by ApplicationStatusBadge.
export const APPLICATION_STATUS_TONE: Record<ApplicationStatus, string> = {
  SAVED:               "bg-muted text-muted-foreground",
  READY_TO_APPLY:      "bg-primary/10 text-primary",
  APPLIED:             "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  RECRUITER_CONTACTED: "bg-purple-500/15 text-purple-700 dark:text-purple-300",
  INTERVIEW:           "bg-warning/15 text-warning",
  REJECTED:            "bg-destructive/15 text-destructive",
  OFFER:               "bg-success/15 text-success",
};

// ─── Generated message kinds ─────────────────────────────────

export const MESSAGE_KIND_LABEL: Record<MessageKind, string> = {
  LINKEDIN_CONNECTION: "LinkedIn Connection Note",
  RECRUITER_DM:        "Recruiter DM",
  EMAIL:               "Email",
};

// ─── Match-score bands ───────────────────────────────────────

export type ScoreBand = "STRONG" | "GOOD" | "FAIR" | "WEAK";

export function scoreBand(score: number): ScoreBand {
  if (score >= 80) return "STRONG";
  if (score >= 65) return "GOOD";
  if (score >= 45) return "FAIR";
  return "WEAK";
}

export const SCORE_BAND_LABEL: Record<ScoreBand, string> = {
  STRONG: "Strong match",
  GOOD:   "Good match",
  FAIR:   "Fair match",
  WEAK:   "Weak match",
};

export const SCORE_BAND_TONE: Record<ScoreBand, string> = {
  STRONG: "text-success",
  GOOD:   "text-primary",
  FAIR:   "text-warning",
  WEAK:   "text-destructive",
};

// ─── Tailored-resume sections (drives section ordering in UI/exports) ─

export const RESUME_SECTIONS = [
  "contact",
  "professionalSummary",
  "keySkills",
  "toolsAndTechnologies",
  "workExperience",
  "projects",
  "education",
  "certifications",
  "achievements",
] as const;

// ─── India-specific data for form pickers ────────────────────

export const INDIA_TIER_1_CITIES = [
  "Bengaluru", "Mumbai", "Delhi NCR", "Hyderabad", "Pune",
  "Chennai", "Kolkata", "Ahmedabad", "Gurugram", "Noida",
] as const;

export const INDIA_NOTICE_PERIODS = [
  "Immediate", "15 days", "30 days", "60 days", "90 days",
] as const;

export const WORK_MODES = ["onsite", "hybrid", "remote", "unspecified"] as const;

// ─── Pagination defaults ─────────────────────────────────────

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE     = 100;
