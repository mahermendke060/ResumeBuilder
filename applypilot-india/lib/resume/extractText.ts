import mammoth from "mammoth";
// pdf-parse exposes its parser via the lib subpath to avoid loading its index test fixture.
import pdfParse from "pdf-parse/lib/pdf-parse.js";

export const PDF_MIME  = "application/pdf";
export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export class ResumeExtractError extends Error {
  constructor(message: string, public readonly cause?: unknown) {
    super(message);
    this.name = "ResumeExtractError";
  }
}

export interface ExtractResult {
  text: string;
  charCount: number;
  pageCount?: number;
  warnings: string[];
}

// ─── Public API ──────────────────────────────────────────────

export async function extractResumeText(args: {
  buffer: Buffer;
  mimeType: string;
}): Promise<ExtractResult> {
  switch (args.mimeType) {
    case PDF_MIME:  return extractPdf(args.buffer);
    case DOCX_MIME: return extractDocx(args.buffer);
    default:
      throw new ResumeExtractError(`Unsupported file type: ${args.mimeType}. Upload PDF or DOCX.`);
  }
}

// ─── PDF ─────────────────────────────────────────────────────

async function extractPdf(buf: Buffer): Promise<ExtractResult> {
  try {
    const result = await pdfParse(buf);
    const text = normalize(result.text ?? "");
    if (!text) {
      throw new ResumeExtractError(
        "PDF appears to be image-based or empty. Please upload a text-based PDF or DOCX.",
      );
    }
    return {
      text,
      charCount: text.length,
      pageCount: result.numpages,
      warnings: warnIfShort(text),
    };
  } catch (err) {
    if (err instanceof ResumeExtractError) throw err;
    throw new ResumeExtractError("Failed to read PDF", err);
  }
}

// ─── DOCX ────────────────────────────────────────────────────

async function extractDocx(buf: Buffer): Promise<ExtractResult> {
  try {
    const result = await mammoth.extractRawText({ buffer: buf });
    const text = normalize(result.value ?? "");
    if (!text) {
      throw new ResumeExtractError("DOCX file is empty or unreadable.");
    }
    const warnings = [
      ...warnIfShort(text),
      ...(result.messages ?? []).filter(m => m.type === "warning").map(m => m.message),
    ];
    return { text, charCount: text.length, warnings };
  } catch (err) {
    if (err instanceof ResumeExtractError) throw err;
    throw new ResumeExtractError("Failed to read DOCX", err);
  }
}

// ─── Helpers ─────────────────────────────────────────────────

function normalize(s: string): string {
  return s
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")    // trim trailing spaces on lines
    .replace(/\n{3,}/g, "\n\n")    // collapse 3+ blank lines to 2
    .replace(/[ \t]{2,}/g, " ")    // collapse runs of horizontal whitespace
    .trim();
}

function warnIfShort(text: string): string[] {
  return text.length < 400
    ? ["Extracted text is unusually short — parsing accuracy may be reduced."]
    : [];
}
