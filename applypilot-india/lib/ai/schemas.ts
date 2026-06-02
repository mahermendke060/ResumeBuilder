import { z } from "zod";

// ─── Primitives ──────────────────────────────────────────────

const NonEmpty = z.string().trim().min(1);
const OptStr   = z.string().trim().optional().nullable().transform(v => v ?? undefined);
const OptNum   = z.number().nullable().optional().transform(v => v ?? undefined);
const Score    = z.number().nullable().optional().transform(v => (v != null && isFinite(v)) ? Math.min(100, Math.max(0, Math.round(v))) : 0);
const StrList  = z.array(z.string().trim().min(1)).default([]);

// Accepts null / undefined / object-arrays → always outputs string[]
const SafeStrList = z
  .union([
    z.array(z.union([
      z.string().trim(),
      z.object({}).passthrough().transform(() => ""),
    ])).transform(arr => arr.filter((s): s is string => typeof s === "string" && s.length > 0)),
    z.null(),
    z.undefined(),
  ])
  .transform(v => v ?? [])
  .default([]);

const DateRange = z.object({
  start:   OptStr,
  end:     OptStr,
  current: z.boolean().default(false),
});

// ─── Enum helper — survives "onsite|hybrid|remote" pipe-syntax ───

function pickEnum<T extends string>(valid: readonly T[], fallback: T) {
  return z
    .string()
    .nullable()
    .optional()
    .transform((v): T => {
      if (!v) return fallback;
      const token = v
        .split(/[|,/\s]+/)
        .map(t => t.trim())
        .find(t => (valid as readonly string[]).includes(t));
      return (token as T | undefined) ?? fallback;
    })
    .pipe(z.enum(valid as [T, ...T[]]));
}

const WorkMode   = pickEnum(["onsite","hybrid","remote","unspecified"] as const, "unspecified");
const Employment = pickEnum(["full_time","part_time","contract","internship","unspecified"] as const, "unspecified");
const Seniority  = pickEnum(["intern","junior","mid","senior","lead","manager","director","unspecified"] as const, "unspecified");

// ─── Qualification — LLM returns string OR {degree,field,interest} ───────────

const QualificationItem = z.union([
  z.string().trim().min(1),
  z.object({
    degree:   z.string().optional(),
    field:    z.union([z.string(), z.array(z.string())]).optional(),
    interest: z.string().optional(),
  }).transform(obj => {
    const field = Array.isArray(obj.field) ? obj.field.join(" / ") : (obj.field ?? "");
    return [obj.degree, field].filter(Boolean).join(" in ") || "Qualification";
  }),
]);

// ─── 1. Parsed Resume ─────────────────────────────────────────

export const ParsedResumeSchema = z.object({
  contact: z.object({
    fullName:  OptStr,
    email:     OptStr,
    phone:     OptStr,
    location:  OptStr,
    linkedin:  OptStr,
    github:    OptStr,
    portfolio: OptStr,
  }).optional().nullable().default({}),

  summary:         OptStr,
  yearsExperience: z.number().min(0).max(60).optional(),
  skills:          StrList,
  tools:           StrList,

  workExperience: z.array(z.object({
    company:      NonEmpty,
    title:        NonEmpty,
    location:     OptStr,
    range:        DateRange,
    bullets:      StrList,
    technologies: StrList,
  })).default([]),

  projects: z.array(z.object({
    name:         NonEmpty,
    description:  OptStr,
    technologies: StrList,
    link:         OptStr,
    bullets:      StrList,
  })).default([]),

  education: z.array(z.object({
    institution: NonEmpty,
    degree:      OptStr,
    field:       OptStr,
    range:       DateRange,
    grade:       OptStr,
  })).default([]),

  certifications: z.array(z.object({
    name:   NonEmpty,
    issuer: OptStr,
    year:   OptStr,
  })).default([]),

  achievements: StrList,
  languages:    StrList,
});
export type ParsedResume = z.infer<typeof ParsedResumeSchema>;

// ─── 2. Parsed Job Description ────────────────────────────────

export const ParsedJobSchema = z.object({
  title:              NonEmpty,
  company:            OptStr,
  location:           OptStr,
  workMode:           WorkMode.default("unspecified"),
  employmentType:     Employment.default("unspecified"),
  seniority:          Seniority.default("unspecified"),
  yearsExperienceMin: OptNum,
  yearsExperienceMax: OptNum,
  requiredSkills:     StrList,
  preferredSkills:    StrList,
  tools:              StrList,
  keywords:           StrList,
  responsibilities:   StrList,
  qualifications:     z.array(QualificationItem).default([]),
  educationRequirements: SafeStrList,
  certifications:     StrList,
  benefits:           SafeStrList,
  domain:             OptStr,
});
export type ParsedJob = z.infer<typeof ParsedJobSchema>;

// ─── 3. Match Score ───────────────────────────────────────────
// Every sub-object is nullable — llama3.2 omits or nulls them freely.

export const MatchScoreSchema = z.object({
  requiredSkills: z
    .object({ score: Score, matched: SafeStrList, missing: SafeStrList })
    .nullable().optional()
    .transform(v => v ?? { score: 0, matched: [], missing: [] }),

  keywords: z
    .object({ score: Score, matched: SafeStrList, missing: SafeStrList })
    .nullable().optional()
    .transform(v => v ?? { score: 0, matched: [], missing: [] }),

  experience: z
    .object({
      score:          Score,
      candidateYears: OptNum,
      requiredYears:  OptNum,
      note:           OptStr,
    })
    .nullable().optional()
    .transform(v => v ?? { score: 0, candidateYears: undefined, requiredYears: undefined, note: undefined }),

  roleAlignment: z
    .object({ score: Score, note: OptStr })
    .nullable().optional()
    .transform(v => v ?? { score: 0, note: undefined }),

  semanticSimilarity: z
    .object({ score: Score })
    .nullable().optional()
    .transform(v => v ?? { score: 0 }),

  educationCertifications: z
    .object({ score: Score, note: OptStr })
    .nullable().optional()
    .transform(v => v ?? { score: 0, note: undefined }),

  locationPreference: z
    .object({ score: Score, note: OptStr })
    .nullable().optional()
    .transform(v => v ?? { score: 0, note: undefined }),

  rationale: z.string().trim().nullable().optional()
    .transform(v => (v && v.length > 0) ? v.slice(0, 800) : "No rationale provided."),
});
export type MatchScoreSignals = z.infer<typeof MatchScoreSchema>;

// ─── 4. Keyword Gap ───────────────────────────────────────────

export const KeywordGapSchema = z.object({
  matchedKeywords:        SafeStrList,
  missingKeywords:        SafeStrList,
  importantMissingSkills: SafeStrList,
  toolsMissing:           SafeStrList,
  learningGaps: z
    .array(z.object({
      topic:      NonEmpty,
      why:        NonEmpty,
      suggestion: OptStr,
    }))
    .nullable().optional()
    .transform(v => v ?? []),
  honestSuggestions: SafeStrList,
});
export type KeywordGap = z.infer<typeof KeywordGapSchema>;

// ─── 5. Tailored Resume ───────────────────────────────────────

export const TailoredResumeSchema = z.object({
  contact:              ParsedResumeSchema.shape.contact.optional().nullable().default({}),
  professionalSummary:  NonEmpty.max(800),
  keySkills:            StrList,
  toolsAndTechnologies: StrList,

  workExperience: z.array(z.object({
    company:  NonEmpty,
    title:    NonEmpty,
    location: OptStr,
    range:    DateRange,
    bullets:  z.array(NonEmpty).min(1),
  })).default([]),

  projects: z.array(z.object({
    name:         NonEmpty,
    description:  OptStr,
    technologies: StrList,
    bullets:      StrList,
  })).default([]),

  education:      ParsedResumeSchema.shape.education,
  certifications: ParsedResumeSchema.shape.certifications,
  achievements:   StrList,

  groundingNotes: z
    .object({
      skillsAddedFromResume:      SafeStrList,
      skillsRefusedAsLearningGap: SafeStrList,
    })
    .nullable().optional()
    .transform(v => v ?? { skillsAddedFromResume: [], skillsRefusedAsLearningGap: [] }),
});
export type TailoredResume = z.infer<typeof TailoredResumeSchema>;

// ─── 6. Recruiter Message bundle ──────────────────────────────

export const RecruiterMessageSchema = z.object({
  linkedinConnection: z.object({ body: NonEmpty.max(300) }),
  recruiterDm:        z.object({ body: NonEmpty.max(900) }),
  email: z.object({
    subject: NonEmpty.max(120),
    body:    NonEmpty.max(2000),
  }),
});
export type RecruiterMessageBundle = z.infer<typeof RecruiterMessageSchema>;

// ─── 7. Cover Letter ──────────────────────────────────────────

export const CoverLetterSchema = z.object({
  body:      NonEmpty,
  wordCount: z.number().int().min(150).max(350),
});
export type CoverLetterOutput = z.infer<typeof CoverLetterSchema>;

// ─── 8. Job Ranking ───────────────────────────────────────────

export const JobRankSchema = z.object({
  rankings: z.array(z.object({
    jobId:     NonEmpty,
    rankScore: z.number().min(0).max(1),
    reason:    NonEmpty.max(240),
  })).default([]),
});
export type JobRank = z.infer<typeof JobRankSchema>;

// ─── Schema registry ──────────────────────────────────────────

export type SchemaName =
  | "ParsedResume"
  | "ParsedJob"
  | "MatchScore"
  | "KeywordGap"
  | "TailoredResume"
  | "RecruiterMessage"
  | "CoverLetter"
  | "JobRank";

export const Schemas = {
  ParsedResume:     ParsedResumeSchema,
  ParsedJob:        ParsedJobSchema,
  MatchScore:       MatchScoreSchema,
  KeywordGap:       KeywordGapSchema,
  TailoredResume:   TailoredResumeSchema,
  RecruiterMessage: RecruiterMessageSchema,
  CoverLetter:      CoverLetterSchema,
  JobRank:          JobRankSchema,
} as const;