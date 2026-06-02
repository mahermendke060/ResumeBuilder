import { revalidatePath } from "next/cache";
import { CheckCircle2, User, MapPin, Briefcase, Link as LinkIcon } from "lucide-react";
import { prisma } from "@/lib/db/prisma";
import { requireUserId } from "@/lib/auth/session";
import {
  INDIA_TIER_1_CITIES,
  INDIA_NOTICE_PERIODS,
} from "@/lib/utils/constants";
import { isValidHttpUrl, normalizeIndianPhone } from "@/lib/utils/validators";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const userId = await requireUserId();

  const [user, profile] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true } }),
    prisma.userProfile.findUnique({ where: { userId } }),
  ]);

  if (!user) return null;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">Profile details power match scoring and recommendations.</p>
      </header>

      <form action={saveProfileAction} className="space-y-6 rounded-xl border bg-card p-6">
        <Section title="Account" icon={<User className="h-4 w-4" />}>
          <Field label="Name">
            <input name="name" defaultValue={user.name ?? ""} maxLength={120} className={inputCls()} />
          </Field>
          <Field label="Email">
            <input value={user.email} readOnly className={inputCls() + " bg-muted text-muted-foreground"} />
          </Field>
        </Section>

        <Section title="Location" icon={<MapPin className="h-4 w-4" />}>
          <Field label="Phone (India)">
            <input
              name="phone"
              defaultValue={profile?.phone ?? ""}
              placeholder="+91 9XXXXXXXXX"
              className={inputCls()}
              maxLength={20}
            />
          </Field>
          <Field label="Current location">
            <input
              name="location"
              defaultValue={profile?.location ?? ""}
              list="india-cities"
              placeholder="Bengaluru, India"
              className={inputCls()}
              maxLength={120}
            />
            <datalist id="india-cities">
              {INDIA_TIER_1_CITIES.map((c) => <option key={c} value={c} />)}
            </datalist>
          </Field>
          <Field label="Preferred cities" hint="Comma-separated">
            <input
              name="preferredCities"
              defaultValue={(profile?.preferredCities ?? []).join(", ")}
              placeholder="Bengaluru, Pune, Remote"
              className={inputCls()}
              maxLength={400}
            />
          </Field>
        </Section>

        <Section title="Career" icon={<Briefcase className="h-4 w-4" />}>
          <Field label="Current title">
            <input
              name="currentTitle"
              defaultValue={profile?.currentTitle ?? ""}
              placeholder="Senior Software Engineer"
              className={inputCls()}
              maxLength={120}
            />
          </Field>
          <Field label="Years of experience">
            <input
              name="yearsExperience"
              type="number"
              step="0.5"
              min="0" max="60"
              defaultValue={profile?.yearsExperience?.toString() ?? ""}
              className={inputCls()}
            />
          </Field>
          <Field label="Preferred roles" hint="Comma-separated">
            <input
              name="preferredRoles"
              defaultValue={(profile?.preferredRoles ?? []).join(", ")}
              placeholder="Backend Engineer, Platform Engineer"
              className={inputCls()}
              maxLength={400}
            />
          </Field>
          <Field label="Notice period">
            <select name="noticePeriod" defaultValue={profile?.noticePeriod ?? ""} className={inputCls()}>
              <option value="">—</option>
              {INDIA_NOTICE_PERIODS.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </Field>
          <Field label="Expected CTC" hint="e.g. ₹25 LPA, optional">
            <input
              name="expectedCtc"
              defaultValue={profile?.expectedCtc ?? ""}
              placeholder="₹25 LPA"
              className={inputCls()}
              maxLength={60}
            />
          </Field>
        </Section>

        <Section title="Links" icon={<LinkIcon className="h-4 w-4" />}>
          <Field label="LinkedIn URL">
            <input
              name="linkedinUrl"
              type="url"
              defaultValue={profile?.linkedinUrl ?? ""}
              placeholder="https://linkedin.com/in/…"
              className={inputCls()}
              maxLength={500}
            />
          </Field>
          <Field label="GitHub URL">
            <input
              name="githubUrl"
              type="url"
              defaultValue={profile?.githubUrl ?? ""}
              placeholder="https://github.com/…"
              className={inputCls()}
              maxLength={500}
            />
          </Field>
          <Field label="Portfolio URL">
            <input
              name="portfolioUrl"
              type="url"
              defaultValue={profile?.portfolioUrl ?? ""}
              placeholder="https://…"
              className={inputCls()}
              maxLength={500}
            />
          </Field>
        </Section>

        <div className="flex justify-end border-t pt-4">
          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            <CheckCircle2 className="h-4 w-4" /> Save changes
          </button>
        </div>
      </form>
    </div>
  );
}

// ─── Server action ───────────────────────────────────────────

async function saveProfileAction(formData: FormData): Promise<void> {
  "use server";
  const userId = await requireUserId();

  const get  = (k: string) => (formData.get(k)?.toString() ?? "").trim();
  const list = (k: string) => get(k).split(",").map(s => s.trim()).filter(Boolean);

  const phone        = get("phone");
  const linkedinUrl  = get("linkedinUrl");
  const githubUrl    = get("githubUrl");
  const portfolioUrl = get("portfolioUrl");
  const yearsRaw     = get("yearsExperience");

  const years = yearsRaw ? Number(yearsRaw) : null;
  const validUrl = (u: string) => !u || isValidHttpUrl(u);

  await Promise.all([
    prisma.user.update({
      where: { id: userId },
      data: { name: get("name") || null },
    }),
    prisma.userProfile.upsert({
      where: { userId },
      update: {
        phone:           phone ? normalizeIndianPhone(phone) : null,
        location:        get("location") || null,
        preferredCities: list("preferredCities"),
        preferredRoles:  list("preferredRoles"),
        currentTitle:    get("currentTitle") || null,
        yearsExperience: Number.isFinite(years) ? years : null,
        noticePeriod:    get("noticePeriod") || null,
        expectedCtc:     get("expectedCtc") || null,
        linkedinUrl:     validUrl(linkedinUrl)  ? (linkedinUrl  || null) : null,
        githubUrl:       validUrl(githubUrl)    ? (githubUrl    || null) : null,
        portfolioUrl:    validUrl(portfolioUrl) ? (portfolioUrl || null) : null,
      },
      create: {
        userId,
        phone:           phone ? normalizeIndianPhone(phone) : null,
        location:        get("location") || null,
        preferredCities: list("preferredCities"),
        preferredRoles:  list("preferredRoles"),
        currentTitle:    get("currentTitle") || null,
        yearsExperience: Number.isFinite(years) ? years : null,
        noticePeriod:    get("noticePeriod") || null,
        expectedCtc:     get("expectedCtc") || null,
        linkedinUrl:     validUrl(linkedinUrl)  ? (linkedinUrl  || null) : null,
        githubUrl:       validUrl(githubUrl)    ? (githubUrl    || null) : null,
        portfolioUrl:    validUrl(portfolioUrl) ? (portfolioUrl || null) : null,
      },
    }),
  ]);

  revalidatePath("/settings");
  revalidatePath("/dashboard");
}

// ─── Primitives ──────────────────────────────────────────────

function Section({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-3">
      <legend className="flex items-center gap-2 text-sm font-semibold">{icon} {title}</legend>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between">
        <label className="text-xs font-medium text-muted-foreground">{label}</label>
        {hint && <span className="text-[10px] text-muted-foreground">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

function inputCls(): string {
  return "h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring";
}
