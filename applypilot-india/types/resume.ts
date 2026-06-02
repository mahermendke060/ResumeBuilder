// Re-exports from the Zod schemas — single source of truth lives in /lib/ai/schemas.ts.
export type {
  ParsedResume,
  TailoredResume,
} from "@/lib/ai/schemas";

export type ResumeMimeType =
  | "application/pdf"
  | "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export interface ResumeUploadResponse {
  resume: {
    id: string;
    fileName: string;
    fileSize: number;
    isPrimary: boolean;
    createdAt: string;
  };
  extraction: {
    charCount: number;
    pageCount?: number;
    warnings: string[];
  };
}

export type ResumeStatus = "MISSING" | "UNPARSED" | "AWAITING_APPROVAL" | "READY";
