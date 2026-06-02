export type {
  ParsedJob,
  JobRank,
} from "@/lib/ai/schemas";

export interface JobCreateInput {
  company:        string;
  title:          string;
  location?:      string;
  jobUrl?:        string;
  rawDescription: string;
  source?:        "manual" | "linkedin" | "naukri";
}

export interface JobAnalysisRow {
  id: string;
  jobId: string;
  resumeId: string;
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
}
