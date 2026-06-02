"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { Sparkles, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils/cn";
import { APP_NAME } from "@/lib/utils/constants";
import {
  isValidEmail,
  validatePassword,
  PASSWORD_RULES,
} from "@/lib/utils/validators";

export default function SignupPage() {
  const router = useRouter();
  const [name, setName]         = useState("");
  const [email, setEmail]       = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string; root?: string }>({});

  const passwordCheck = validatePassword(password);
  const canSubmit = !submitting && isValidEmail(email) && passwordCheck.ok;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});

    const next: typeof errors = {};
    if (!isValidEmail(email))   next.email    = "Please enter a valid email.";
    if (!passwordCheck.ok)      next.password = passwordCheck.reasons.join(" ");
    if (Object.keys(next).length) { setErrors(next); return; }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          name: name.trim() || undefined,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (res.status === 409) {
          setErrors({ email: data.error ?? "An account with this email already exists." });
        } else {
          setErrors({ root: data.error ?? "Could not create your account. Please try again." });
        }
        return;
      }

      // Account created — sign in immediately.
      const signInRes = await signIn("credentials", {
        email,
        password,
        redirect: false,
      });

      if (signInRes?.error) {
        toast.error("Account created, but sign-in failed. Try logging in manually.");
        router.push("/login");
        return;
      }

      toast.success("Welcome aboard!");
      router.push("/dashboard");
      router.refresh();
    } catch {
      setErrors({ root: "Network error. Check your connection and try again." });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-background px-4 py-12">
      <div className="w-full max-w-md">
        <Link href="/" className="mb-8 flex items-center justify-center gap-2 text-sm font-semibold">
          <Sparkles className="h-4 w-4 text-primary" />
          <span>{APP_NAME}</span>
        </Link>

        <div className="rounded-xl border bg-card p-6 shadow-sm">
          <h1 className="text-2xl font-semibold tracking-tight">Create your account</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Local-first. Your resume stays on your machine.
          </p>

          <form onSubmit={onSubmit} className="mt-6 space-y-4" noValidate>
            <Field label="Name (optional)" htmlFor="name">
              <input
                id="name"
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputClass()}
                placeholder="Aanya Sharma"
                maxLength={120}
              />
            </Field>

            <Field label="Email" htmlFor="email" error={errors.email}>
              <input
                id="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputClass(!!errors.email)}
                placeholder="you@example.com"
                maxLength={254}
              />
            </Field>

            <Field label="Password" htmlFor="password" error={errors.password}>
              <input
                id="password"
                type="password"
                autoComplete="new-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputClass(!!errors.password)}
                minLength={PASSWORD_RULES.minLength}
              />
              <PasswordHint password={password} />
            </Field>

            {errors.root && (
              <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {errors.root}
              </p>
            )}

            <button
              type="submit"
              disabled={!canSubmit}
              className={cn(
                "inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors",
                "hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60",
              )}
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {submitting ? "Creating account…" : "Create account"}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-muted-foreground">
            Already have an account?{" "}
            <Link href="/login" className="font-medium text-primary hover:underline">
              Log in
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}

// ─── Local UI primitives (kept inline; not reused elsewhere) ──

function Field({
  label, htmlFor, error, children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium">
        {label}
      </label>
      {children}
      {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
    </div>
  );
}

function inputClass(hasError = false): string {
  return cn(
    "flex h-10 w-full rounded-md border bg-background px-3 py-2 text-sm",
    "placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring",
    "disabled:cursor-not-allowed disabled:opacity-50",
    hasError ? "border-destructive" : "border-input",
  );
}

function PasswordHint({ password }: { password: string }) {
  if (!password) {
    return (
      <p className="mt-1 text-xs text-muted-foreground">
        At least {PASSWORD_RULES.minLength} characters with a letter and a number.
      </p>
    );
  }
  const checks = [
    [`At least ${PASSWORD_RULES.minLength} characters`, password.length >= PASSWORD_RULES.minLength],
    ["A letter",                                         /[A-Za-z]/.test(password)],
    ["A number",                                         /\d/.test(password)],
  ] as const;
  return (
    <ul className="mt-1.5 space-y-0.5 text-xs">
      {checks.map(([label, ok]) => (
        <li key={label} className={ok ? "text-success" : "text-muted-foreground"}>
          {ok ? "✓" : "·"} {label}
        </li>
      ))}
    </ul>
  );
}
