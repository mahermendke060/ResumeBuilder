// Re-exports + UI-facing helper types. Schemas + inferred types live in /lib/ai/schemas.ts.

export type {
  MatchScoreSignals,
  KeywordGap,
  RecruiterMessageBundle,
  CoverLetterOutput,
  ParsedResume,
  ParsedJob,
  TailoredResume,
  JobRank,
  SchemaName,
} from "@/lib/ai/schemas";

export type {
  ComponentScores,
  FinalMatchScore,
} from "@/lib/ai/scoring";

// Server↔client wire shapes (UI components rely on these for type safety).

export interface AnalyzeResponse {
  analysis: {
    id: string;
    overallScore: number;
    requiredSkillsScore: number;
    keywordScore: number;
    experienceScore: number;
    roleAlignmentScore: number;
    semanticScore: number;
    educationScore: number;
    locationScore: number;
    matchedKeywords: string[];
    missingKeywords: string[];
    importantMissing: string[];
    toolsMissing: string[];
    learningGaps: string[];
    suggestions: string[];
    details: unknown;
    createdAt: string;
  };
  semanticCosine?: number;
  embedWarning?: string;
}

export interface OllamaModelTier {
  main:  string;   // e.g. "qwen3:14b"
  fast:  string;   // e.g. "qwen3:8b"
  embed: string;   // e.g. "mxbai-embed-large"
}
