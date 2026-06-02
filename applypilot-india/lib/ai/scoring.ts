import type { MatchScoreSignals, KeywordGap } from "./schemas";
import { cosineToScore } from "./embeddings";

// ─── Weights (must sum to 1.0) ───────────────────────────────

export const WEIGHTS = {
  requiredSkills:          0.30,
  keywords:                0.20,
  experience:              0.20,
  roleAlignment:           0.10,
  semanticSimilarity:      0.10,
  educationCertifications: 0.05,
  locationPreference:      0.05,
} as const;

// Compile-time guard that weights sum to 1.0 (within float tolerance).
const _weightSum = Object.values(WEIGHTS).reduce((a, b) => a + b, 0);
if (Math.abs(_weightSum - 1) > 1e-6) {
  throw new Error(`Scoring weights must sum to 1.0, got ${_weightSum}`);
}

// ─── Types ───────────────────────────────────────────────────

export interface ComponentScores {
  requiredSkills: number;
  keywords: number;
  experience: number;
  roleAlignment: number;
  semanticSimilarity: number;
  educationCertifications: number;
  locationPreference: number;
}

export interface FinalMatchScore {
  overall: number;                    // 0–100
  components: ComponentScores;        // each 0–100
  weighted: ComponentScores;          // each component's weighted contribution (0–100 of overall)
  rationale: string;
}

// ─── Pure scalar helpers ─────────────────────────────────────

export function clampScore(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/** Score experience match deterministically: 100 when candidate>=required, linear ramp otherwise. */
export function experienceScore(candidateYears?: number, requiredYears?: number): number {
  if (requiredYears == null || requiredYears <= 0) return 100;
  if (candidateYears == null) return 0;
  if (candidateYears >= requiredYears) return 100;
  return clampScore((candidateYears / requiredYears) * 100);
}

// ─── Final scoring ───────────────────────────────────────────

/**
 * Combine LLM signals with the deterministic semantic-similarity score from pgvector
 * and produce the final auditable match score.
 *
 * The LLM-supplied semanticSimilarity.score is intentionally overridden by the
 * cosine-derived value when one is provided — that path is more reliable.
 */
export function computeFinalScore(args: {
  signals: MatchScoreSignals;
  semanticCosine?: number;            // -1..1; from pgvector
}): FinalMatchScore {
  const semantic = args.semanticCosine != null
    ? cosineToScore(args.semanticCosine)
    : clampScore(args.signals.semanticSimilarity.score);

  // Optional deterministic override for experience to keep it auditable.
  const expDeterministic = experienceScore(
    args.signals.experience.candidateYears,
    args.signals.experience.requiredYears,
  );

  const components: ComponentScores = {
    requiredSkills:          clampScore(args.signals.requiredSkills.score),
    keywords:                clampScore(args.signals.keywords.score),
    experience:              clampScore(Math.round((expDeterministic + clampScore(args.signals.experience.score)) / 2)),
    roleAlignment:           clampScore(args.signals.roleAlignment.score),
    semanticSimilarity:      semantic,
    educationCertifications: clampScore(args.signals.educationCertifications.score),
    locationPreference:      clampScore(args.signals.locationPreference.score),
  };

  const weighted: ComponentScores = {
    requiredSkills:          components.requiredSkills          * WEIGHTS.requiredSkills,
    keywords:                components.keywords                * WEIGHTS.keywords,
    experience:              components.experience              * WEIGHTS.experience,
    roleAlignment:           components.roleAlignment           * WEIGHTS.roleAlignment,
    semanticSimilarity:      components.semanticSimilarity      * WEIGHTS.semanticSimilarity,
    educationCertifications: components.educationCertifications * WEIGHTS.educationCertifications,
    locationPreference:      components.locationPreference      * WEIGHTS.locationPreference,
  };

  const overall = clampScore(
    Object.values(weighted).reduce((sum, v) => sum + v, 0),
  );

  return {
    overall,
    components,
    weighted,
    rationale: args.signals.rationale,
  };
}

// ─── Persistence-shape helper for JobAnalysis ────────────────

/**
 * Build the JobAnalysis row shape expected by Prisma — keeps the route handler clean.
 */
export function buildJobAnalysisRow(args: {
  jobId: string;
  resumeId: string;
  finalScore: FinalMatchScore;
  signals: MatchScoreSignals;
  gap: KeywordGap;
}) {
  const { finalScore, signals, gap } = args;
  return {
    jobId: args.jobId,
    resumeId: args.resumeId,
    overallScore:        finalScore.overall,
    requiredSkillsScore: finalScore.components.requiredSkills,
    keywordScore:        finalScore.components.keywords,
    experienceScore:     finalScore.components.experience,
    roleAlignmentScore:  finalScore.components.roleAlignment,
    semanticScore:       finalScore.components.semanticSimilarity,
    educationScore:      finalScore.components.educationCertifications,
    locationScore:       finalScore.components.locationPreference,
    matchedKeywords:  gap.matchedKeywords,
    missingKeywords:  gap.missingKeywords,
    importantMissing: gap.importantMissingSkills,
    toolsMissing:     gap.toolsMissing,
    learningGaps:     gap.learningGaps.map(g => g.topic),
    suggestions:      gap.honestSuggestions,
    details: JSON.parse(JSON.stringify({
      weights:    WEIGHTS,
      components: finalScore.components,
      weighted:   finalScore.weighted,
      rationale:  finalScore.rationale,
      signals,
      gap,
    })),
  };
}
