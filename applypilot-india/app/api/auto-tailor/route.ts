import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireUserId } from "@/lib/auth/session";
import {
  generateTailoredResumeWithOllama,
  generateKeywordGapWithOllama,
  parseJobDescriptionWithOllama,
  OllamaError,
} from "@/lib/ai/ollamaService";
import {
  ParsedResumeSchema,
  ParsedJobSchema,
  type ParsedResume,
  type TailoredResume,
  type KeywordGap,
} from "@/lib/ai/schemas";
import { getDomainById } from "@/lib/utils/domains";
import { isValidLinkedInUrl } from "@/lib/linkedin/scraper";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const BodySchema = z.object({
  domainId: z.string().min(1),
});

const MAIN_MODEL = process.env.OLLAMA_MAIN_MODEL ?? "qwen3:14b";

export async function POST(req: Request) {
  let userId: string;
  try {
    userId = await requireUserId();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = BodySchema.safeParse(await safeJson(req));
  if (!body.success) {
    return NextResponse.json({ error: "Invalid body", issues: body.error.issues }, { status: 400 });
  }

  const domain = getDomainById(body.data.domainId);
  if (!domain) {
    return NextResponse.json({ error: "Invalid domain" }, { status: 400 });
  }

  // ─── Get user's profile (for LinkedIn URL) ─────────────────────
  const userProfile = await prisma.userProfile.findUnique({
    where: { userId },
    select: { linkedinUrl: true },
  });

  const hasLinkedIn = userProfile?.linkedinUrl && isValidLinkedInUrl(userProfile.linkedinUrl);

  // ─── Get user's primary resume ────────────────────────────────
  const resume = await prisma.resume.findFirst({
    where: { userId, isPrimary: true },
    select: { id: true, parsed: { select: { data: true } } },
  });

  if (!resume) {
    return NextResponse.json(
      { error: "No primary resume found. Please upload and set a primary resume first." },
      { status: 409 },
    );
  }

  if (!resume.parsed?.data) {
    return NextResponse.json(
      { error: "Resume not parsed yet. Please parse your resume first." },
      { status: 409 },
    );
  }

  const pResume = ParsedResumeSchema.safeParse(resume.parsed.data);
  if (!pResume.success) {
    return NextResponse.json({ error: "Stored resume data is invalid" }, { status: 500 });
  }

  // ─── Parse the domain's sample JD ─────────────────────────────
  let parsedJob: ParsedJob;
  try {
    parsedJob = await parseJobDescriptionWithOllama(domain.sampleJD, {
      company: "Target Company",
      title: domain.name,
    });
  } catch (err) {
    return ollamaErrorResponse(err, "Failed to parse job description");
  }

  // ─── Generate keyword gap ─────────────────────────────────────
  let gap: KeywordGap;
  try {
    gap = await generateKeywordGapWithOllama({
      parsedResume: pResume.data,
      parsedJob: parsedJob,
    });
  } catch (err) {
    return ollamaErrorResponse(err, "Keyword gap analysis failed");
  }

  // ─── Generate tailored resume ────────────────────────────────
  let tailored: TailoredResume;
  try {
    tailored = await generateTailoredResumeWithOllama({
      parsedResume: pResume.data,
      parsedJob: parsedJob,
      keywordGap: gap,
    });
  } catch (err) {
    return ollamaErrorResponse(err, "Tailored resume generation failed");
  }

  // ─── Grounding guard: strip anything not present in the source resume ──
  const { sanitized } = enforceGrounding(tailored, pResume.data);

  // ─── Create a temporary job entry for this domain-based tailoring ───
  const job = await prisma.job.create({
    data: {
      userId,
      company: "Target Company",
      title: domain.name,
      rawDescription: domain.sampleJD,
      source: "manual",
      parsed: {
        create: {
          data: parsedJob,
          modelUsed: MAIN_MODEL,
        },
      },
    },
    select: { id: true },
  });

  // ─── Persist as a new ResumeVersion (unapproved) ───────────────
  const version = await prisma.resumeVersion.create({
    data: {
      userId,
      resumeId: resume.id,
      jobId: job.id,
      label: `Tailored for ${domain.name}`,
      content: sanitized,
      modelUsed: MAIN_MODEL,
      approvedByUser: false,
    },
    select: {
      id: true,
      label: true,
      content: true,
      modelUsed: true,
      approvedByUser: true,
      createdAt: true,
    },
  });

  return NextResponse.json({
    version,
    jobId: job.id,
    linkedinEnriched: hasLinkedIn,
  }, { status: 201 });
}

// ─── Grounding guard (copied from generate-tailored) ─────────────

interface StrippedReport {
  keySkills: string[];
  toolsAndTechnologies: string[];
  workExperienceTechnologies: Array<{ company: string; title: string; removed: string[] }>;
  projectTechnologies: Array<{ name: string; removed: string[] }>;
}

function enforceGrounding(t: TailoredResume, source: ParsedResume): { sanitized: TailoredResume; removed: StrippedReport } {
  const allowed = buildAllowedTokenSet(source);

  const filterList = (xs: string[]): { kept: string[]; removed: string[] } => {
    const kept: string[] = [];
    const removed: string[] = [];
    for (const x of xs) (allowed.has(normalize(x)) ? kept : removed).push(x);
    return { kept, removed };
  };

  const ks = filterList(t.keySkills);
  const tt = filterList(t.toolsAndTechnologies);

  const workExperience = t.workExperience.map(w => {
    return w;
  });

  const projects = t.projects.map(p => {
    const tech = filterList(p.technologies);
    return { ...p, technologies: tech.kept, _removed: tech.removed };
  });

  const refused = Array.from(new Set([
    ...t.groundingNotes.skillsRefusedAsLearningGap,
    ...ks.removed,
    ...tt.removed,
  ]));

  const sanitized: TailoredResume = {
    ...t,
    keySkills: ks.kept,
    toolsAndTechnologies: tt.kept,
    workExperience,
    projects: projects.map(({ _removed, ...p }) => p),
    groundingNotes: {
      skillsAddedFromResume: t.groundingNotes.skillsAddedFromResume.filter(s => allowed.has(normalize(s))),
      skillsRefusedAsLearningGap: refused,
    },
  };

  const removed: StrippedReport = {
    keySkills: ks.removed,
    toolsAndTechnologies: tt.removed,
    workExperienceTechnologies: [],
    projectTechnologies: projects
      .filter(p => p._removed.length > 0)
      .map(p => ({ name: p.name, removed: p._removed })),
  };

  return { sanitized, removed };
}

function buildAllowedTokenSet(r: ParsedResume): Set<string> {
  const tokens: string[] = [
    ...r.skills,
    ...r.tools,
    ...r.workExperience.flatMap(w => w.technologies),
    ...r.projects.flatMap(p => p.technologies),
    ...r.certifications.map(c => c.name),
  ];
  return new Set(tokens.map(normalize));
}

function normalize(s: string): string {
  return s.trim().toLowerCase().replace(/[^a-z0-9+#.]+/g, " ").replace(/\s+/g, " ").trim();
}

async function safeJson(req: Request): Promise<unknown> {
  try { return await req.json(); } catch { return {}; }
}

function ollamaErrorResponse(err: unknown, msg: string) {
  if (err instanceof OllamaError) {
    return NextResponse.json({ error: msg, detail: err.message }, { status: 502 });
  }
  return NextResponse.json(
    { error: msg, detail: err instanceof Error ? err.message : String(err) },
    { status: 500 },
  );
}
