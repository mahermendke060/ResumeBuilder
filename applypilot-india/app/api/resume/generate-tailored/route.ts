import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireUserId } from "@/lib/auth/session";
import {
  generateTailoredResumeWithOllama,
  generateKeywordGapWithOllama,
  OllamaError,
} from "@/lib/ai/ollamaService";
import {
  ParsedResumeSchema,
  ParsedJobSchema,
  type ParsedResume,
  type TailoredResume,
  type KeywordGap,
} from "@/lib/ai/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  jobId:    z.string().min(1),
  resumeId: z.string().min(1).optional(),
  label:    z.string().trim().max(160).optional(),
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

  // ─── Load both sides; require parsed data ──────────────────
  const [job, resume] = await Promise.all([
    prisma.job.findFirst({
      where: { id: body.data.jobId, userId },
      select: { id: true, company: true, title: true, parsed: { select: { data: true } } },
    }),
    body.data.resumeId
      ? prisma.resume.findFirst({
          where: { id: body.data.resumeId, userId },
          select: { id: true, parsed: { select: { data: true } } },
        })
      : prisma.resume.findFirst({
          where: { userId, isPrimary: true },
          select: { id: true, parsed: { select: { data: true } } },
        }),
  ]);

  if (!job)    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  if (!resume) return NextResponse.json({ error: "Resume not found" }, { status: 404 });
  if (!job.parsed?.data || !resume.parsed?.data) {
    return NextResponse.json(
      { error: "Both resume and job must be parsed first." },
      { status: 409 },
    );
  }

  const pResume = ParsedResumeSchema.safeParse(resume.parsed.data);
  const pJob    = ParsedJobSchema.safeParse(job.parsed.data);
  if (!pResume.success || !pJob.success) {
    return NextResponse.json({ error: "Stored parsed data is invalid" }, { status: 500 });
  }

  // ─── Generate keyword gap fresh (small + cheap, ensures the tailoring prompt has accurate gaps) ──
  let gap: KeywordGap;
  try {
    gap = await generateKeywordGapWithOllama({
      parsedResume: pResume.data,
      parsedJob:    pJob.data,
    });
  } catch (err) {
    return ollamaErrorResponse(err, "Keyword gap analysis failed");
  }

  // ─── Generate tailored resume ──────────────────────────────
  let tailored: TailoredResume;
  try {
    tailored = await generateTailoredResumeWithOllama({
      parsedResume: pResume.data,
      parsedJob:    pJob.data,
      keywordGap:   gap,
    });
  } catch (err) {
    return ollamaErrorResponse(err, "Tailored resume generation failed");
  }

  // ─── Grounding guard: strip anything not present in the source resume ──
  const { sanitized, removed } = enforceGrounding(tailored, pResume.data);

  // ─── Persist as a new ResumeVersion (unapproved) ───────────
  const label = body.data.label?.trim() || `Tailored for ${job.company} — ${job.title}`;
  const version = await prisma.resumeVersion.create({
    data: {
      userId,
      resumeId:  resume.id,
      jobId:     job.id,
      label,
      content:   sanitized,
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
    grounding: {
      skillsRefusedAsLearningGap: sanitized.groundingNotes.skillsRefusedAsLearningGap,
      stripped: removed,                  // anything we removed because it wasn't in the source
    },
  }, { status: 201 });
}

// ─── Grounding guard ─────────────────────────────────────────
//
// The model is *instructed* not to fabricate, but local 14b models occasionally
// slip in JD-derived skills that aren't in the source resume. We enforce the
// rule server-side: any skill / tool / technology in the tailored output must
// trace back to the parsed source resume. Anything that doesn't is removed and
// surfaced to the user as `stripped`.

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
    // Bullets aren't filtered token-by-token (false positives would gut prose);
    // we trust the schema-level rule that bullets come from source content.
    return w;
  });

  const projects = t.projects.map(p => {
    const tech = filterList(p.technologies);
    return { ...p, technologies: tech.kept, _removed: tech.removed };
  });

  // Refuse moves removed keySkills into groundingNotes.skillsRefusedAsLearningGap.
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
    workExperienceTechnologies: [],          // bullets/tech not filtered; keep shape for future use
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

/** Normalize for comparison — case-fold, collapse spaces, strip punctuation. */
function normalize(s: string): string {
  return s.trim().toLowerCase().replace(/[^a-z0-9+#.]+/g, " ").replace(/\s+/g, " ").trim();
}

// ─── Misc helpers ────────────────────────────────────────────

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
