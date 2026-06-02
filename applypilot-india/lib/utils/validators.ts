// Reusable client + server validators. Pure functions; no I/O.

import { MAX_RESUME_BYTES, ALLOWED_RESUME_MIME } from "./constants";

// ─── Resume file ─────────────────────────────────────────────

export interface FileValidationResult {
  ok: boolean;
  error?: string;
}

export function validateResumeFile(file: File): FileValidationResult {
  if (file.size === 0) return { ok: false, error: "File is empty." };
  if (file.size > MAX_RESUME_BYTES) {
    return { ok: false, error: `File too large. Max ${MAX_RESUME_BYTES / 1024 / 1024}MB.` };
  }
  if (!ALLOWED_RESUME_MIME.includes(file.type as typeof ALLOWED_RESUME_MIME[number])) {
    return { ok: false, error: "Only PDF or DOCX files are allowed." };
  }
  return { ok: true };
}

// ─── Email ───────────────────────────────────────────────────

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;

export function isValidEmail(value: string): boolean {
  return EMAIL_RE.test(value.trim());
}

// ─── Phone (India) ───────────────────────────────────────────
// Accept +91 prefix or bare 10-digit; first digit must be 6–9 (Indian mobile).

const INDIA_PHONE_RE = /^(?:\+?91[\s-]?)?[6-9]\d{9}$/;

export function isValidIndianPhone(value: string): boolean {
  return INDIA_PHONE_RE.test(value.replace(/\s+/g, ""));
}

export function normalizeIndianPhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) return `+91${digits.slice(2)}`;
  if (digits.length === 10) return `+91${digits}`;
  return value.trim();
}

// ─── URL ─────────────────────────────────────────────────────

export function isValidHttpUrl(value: string): boolean {
  try {
    const u = new URL(value.trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

// ─── Password (signup) ───────────────────────────────────────

export interface PasswordRules {
  minLength: number;
  hasLetter: boolean;
  hasNumber: boolean;
}

export const PASSWORD_RULES: PasswordRules = {
  minLength: 8,
  hasLetter: true,
  hasNumber: true,
};

export function validatePassword(value: string): { ok: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (value.length < PASSWORD_RULES.minLength) reasons.push(`At least ${PASSWORD_RULES.minLength} characters.`);
  if (PASSWORD_RULES.hasLetter && !/[A-Za-z]/.test(value)) reasons.push("Must include a letter.");
  if (PASSWORD_RULES.hasNumber && !/\d/.test(value))       reasons.push("Must include a number.");
  return { ok: reasons.length === 0, reasons };
}

// ─── Misc text helpers used in forms ─────────────────────────

export function clampLen(value: string, max: number): string {
  return value.length > max ? value.slice(0, max) : value;
}

export function wordCount(value: string): number {
  return value.trim().split(/\s+/).filter(Boolean).length;
}

export function isBlank(value: string | null | undefined): boolean {
  return !value || !value.trim();
}
