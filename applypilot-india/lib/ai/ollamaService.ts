import { Ollama } from "ollama";
import { z } from "zod";
import {
  Schemas,
  type SchemaName,
  type ParsedResume,
  type ParsedJob,
  type MatchScoreSignals,
  type KeywordGap,
  type TailoredResume,
  type RecruiterMessageBundle,
  type CoverLetterOutput,
  type JobRank,
} from "./schemas";
import { Prompts } from "./prompts";

// ─── Config ──────────────────────────────────────────────────

const BASE_URL    = process.env.OLLAMA_BASE_URL    ?? "http://31.97.236.214:11434";
const MAIN_MODEL  = process.env.OLLAMA_MAIN_MODEL  ?? "phi3:mini";
const FAST_MODEL  = process.env.OLLAMA_FAST_MODEL  ?? "phi3:mini";
const EMBED_MODEL = process.env.OLLAMA_EMBED_MODEL ?? "mxbai-embed-large";

const TIMEOUT_MAIN  = Number(process.env.OLLAMA_TIMEOUT_MAIN_MS  ?? 600_000);
const TIMEOUT_FAST  = Number(process.env.OLLAMA_TIMEOUT_FAST_MS  ?? 600_000);
const TIMEOUT_EMBED = Number(process.env.OLLAMA_TIMEOUT_EMBED_MS ?? 600_000);
const MAX_RETRIES   = Number(process.env.OLLAMA_MAX_RETRIES      ?? 2);

const ollama = new Ollama({ host: BASE_URL });

// ─── Types ───────────────────────────────────────────────────

type ModelTier = "main" | "fast";

interface CallOptions<S extends SchemaName> {
  tier: ModelTier;
  prompt: string;
  system?: string;
  temperature: number;
  schema: S;
}

type SchemaOutput<S extends SchemaName> = z.infer<(typeof Schemas)[S]>;

export class OllamaError extends Error {
  constructor(message: string, public override readonly cause?: unknown) {
    super(message);
    this.name = "OllamaError";
  }
}

// ─── Core: JSON-mode call with Zod validation + retry ────────

async function callOllama<S extends SchemaName>(opts: CallOptions<S>): Promise<SchemaOutput<S>> {
  const model   = opts.tier === "main" ? MAIN_MODEL : FAST_MODEL;
  const timeout = opts.tier === "main" ? TIMEOUT_MAIN : TIMEOUT_FAST;
  const schema  = Schemas[opts.schema];

  let lastError: unknown;
  let lastRaw = "";

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const userPrompt = attempt === 0
      ? opts.prompt
      : `${opts.prompt}\n\nPrevious response was invalid: ${truncate(String(lastError), 400)}\nRaw: ${truncate(lastRaw, 300)}\nReturn ONLY valid JSON matching the required schema.`;

    try {
      const res = await withTimeout(
        ollama.generate({
          model,
          prompt: userPrompt,
          system: opts.system,
          format: "json",
          stream: false,
          keep_alive: -1, 
          think: false,   // disable qwen3 thinking mode — it returns {} with format:json
          options: {
            temperature: opts.temperature,
            num_ctx: 8192,         // ← CHANGE: was 8192/4096, saves ~600MB KV cache
            num_predict: 4096,   
          },
        }),
        timeout,
      );

      lastRaw = res.response ?? "";

      // ── DEBUG: log raw model output (remove after confirming it works) ──
      console.log(`=== RAW MODEL OUTPUT (attempt ${attempt + 1}) ===`);
      console.log(lastRaw.slice(0, 1000));

      const json      = safeJsonParse(lastRaw);
      const sanitized = sanitizeForSchema(opts.schema, json);
      const parsed    = schema.safeParse(sanitized);

      if (parsed.success) return parsed.data as SchemaOutput<S>;
      lastError = parsed.error.issues.map(i => `${i.path.join(".")}: ${i.message}`).join("; ");
      console.log(`=== ZOD VALIDATION FAILED (attempt ${attempt + 1}) ===`, lastError);
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      console.log(`=== CALL ERROR (attempt ${attempt + 1}) ===`, lastError);
    }
  }

  throw new OllamaError(
    `Ollama call failed for schema ${opts.schema} after ${MAX_RETRIES + 1} attempts: ${String(lastError)}`,
  );
}

// ─── Embeddings ──────────────────────────────────────────────

async function callEmbedding(text: string): Promise<number[]> {
  if (!text || !text.trim()) throw new OllamaError("Cannot embed empty text");
  try {
    const res = await withTimeout(
      ollama.embeddings({ model: EMBED_MODEL, prompt: text }),
      TIMEOUT_EMBED,
    );
    if (!res.embedding?.length) throw new OllamaError("Empty embedding returned");
    return res.embedding;
  } catch (err) {
    throw new OllamaError("Embedding call failed", err);
  }
}

// ─── Public API ───────────────────────────────────────────────

export async function parseResumeWithOllama(rawText: string): Promise<ParsedResume> {
  const { system, user } = Prompts.parseResume(rawText);
  return callOllama({ tier: "main", system, prompt: user, temperature: 0, schema: "ParsedResume" });
}

export async function parseJobDescriptionWithOllama(rawJd: string, hints?: { company?: string; title?: string }): Promise<ParsedJob> {
  const { system, user } = Prompts.parseJob(rawJd, hints);
  return callOllama({ tier: "main", system, prompt: user, temperature: 0, schema: "ParsedJob" });
}

export async function calculateMatchScoreWithOllama(args: {
  parsedResume: ParsedResume;
  parsedJob: ParsedJob;
}): Promise<MatchScoreSignals> {
  const { system, user } = Prompts.matchScore(args.parsedResume, args.parsedJob);
  return callOllama({ tier: "main", system, prompt: user, temperature: 0, schema: "MatchScore" });
}

export async function generateKeywordGapWithOllama(args: {
  parsedResume: ParsedResume;
  parsedJob: ParsedJob;
}): Promise<KeywordGap> {
  const { system, user } = Prompts.keywordGap(args.parsedResume, args.parsedJob);
  return callOllama({ tier: "main", system, prompt: user, temperature: 0, schema: "KeywordGap" });
}

export async function generateTailoredResumeWithOllama(args: {
  parsedResume: ParsedResume;
  parsedJob: ParsedJob;
  keywordGap: KeywordGap;
}): Promise<TailoredResume> {
  const { system, user } = Prompts.tailoredResume(args.parsedResume, args.parsedJob, args.keywordGap);
  return callOllama({ tier: "main", system, prompt: user, temperature: 0.2, schema: "TailoredResume" });
}

export async function generateRecruiterMessageWithOllama(args: {
  parsedResume: ParsedResume;
  parsedJob: ParsedJob;
  candidateName?: string;
}): Promise<RecruiterMessageBundle> {
  const { system, user } = Prompts.recruiterMessage(args.parsedResume, args.parsedJob, args.candidateName);
  return callOllama({ tier: "fast", system, prompt: user, temperature: 0.4, schema: "RecruiterMessage" });
}

export async function generateCoverLetterWithOllama(args: {
  parsedResume: ParsedResume;
  parsedJob: ParsedJob;
  candidateName?: string;
}): Promise<CoverLetterOutput> {
  const { system, user } = Prompts.coverLetter(args.parsedResume, args.parsedJob, args.candidateName);
  return callOllama({ tier: "fast", system, prompt: user, temperature: 0.4, schema: "CoverLetter" });
}

export async function generateResumeEmbedding(parsed: ParsedResume): Promise<number[]> {
  return callEmbedding(resumeEmbedText(parsed));
}

export async function generateJobEmbedding(parsed: ParsedJob): Promise<number[]> {
  return callEmbedding(jobEmbedText(parsed));
}

export async function rankJobsForUser(args: {
  parsedResume: ParsedResume;
  jobs: Array<{ id: string; parsed: ParsedJob }>;
}): Promise<JobRank> {
  const { system, user } = Prompts.jobRanking(args.parsedResume, args.jobs);
  return callOllama({ tier: "fast", system, prompt: user, temperature: 0, schema: "JobRank" });
}

// ─── Helpers ─────────────────────────────────────────────────

function resumeEmbedText(r: ParsedResume): string {
  return [
    r.summary,
    `Skills: ${r.skills.join(", ")}`,
    `Tools: ${r.tools.join(", ")}`,
    r.workExperience.map(w => `${w.title} at ${w.company}: ${w.bullets.join(" ")}`).join("\n"),
    r.projects.map(p => `${p.name}: ${p.description ?? ""} ${p.bullets.join(" ")}`).join("\n"),
  ].filter(Boolean).join("\n").trim();
}

function jobEmbedText(j: ParsedJob): string {
  return [
    `${j.title} ${j.company ?? ""} ${j.location ?? ""}`,
    `Required: ${j.requiredSkills.join(", ")}`,
    `Preferred: ${j.preferredSkills.join(", ")}`,
    `Tools: ${j.tools.join(", ")}`,
    `Responsibilities: ${j.responsibilities.join(" ")}`,
    `Qualifications: ${j.qualifications.join(" ")}`,
  ].filter(Boolean).join("\n").trim();
}

/**
 * Strips qwen3 <think>...</think> blocks, then extracts the last valid
 * JSON object. "Last" wins because models often emit prose first, then JSON.
 */
function safeJsonParse(s: string): unknown {
  // 1. Remove thinking blocks emitted by qwen3 thinking mode
  const stripped = s.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();

  // 2. Try the whole string first (fast path)
  try { return JSON.parse(stripped); } catch { /* fall through */ }

  // 3. Find every {...} block and try from last to first
  const matches = [...stripped.matchAll(/\{[\s\S]*?\}/gs)];
  for (const match of [...matches].reverse()) {
    try { return JSON.parse(match[0]); } catch { /* keep trying */ }
  }

  // 4. Greedy fallback — grab everything between first { and last }
  const greedyMatch = stripped.match(/\{[\s\S]*\}/);
  if (greedyMatch) {
    try { return JSON.parse(greedyMatch[0]); } catch { /* ignore */ }
  }

  throw new OllamaError("Model output was not valid JSON");
}

/**
 * Fills in missing/null fields that the model sometimes omits.
 */
function sanitizeForSchema(schemaName: SchemaName, json: unknown): unknown {
  if (typeof json !== "object" || json === null || Array.isArray(json)) return json;
  const obj = json as Record<string, unknown>;

  if (schemaName === "ParsedResume" || schemaName === "TailoredResume") {
    // Fix missing contact
    if (!obj.contact || typeof obj.contact !== "object" || Array.isArray(obj.contact)) {
      obj.contact = {};
    }

    // Fix yearsExperience null/string → number
    if (obj.yearsExperience === null || obj.yearsExperience === undefined) {
      obj.yearsExperience = 0;
    } else if (typeof obj.yearsExperience === "string") {
      obj.yearsExperience = parseFloat(obj.yearsExperience) || 0;
    }

    // Fix string arrays where model returns [{name:...}] instead of ["..."]
    for (const field of ["skills", "tools", "certifications", "achievements", "languages"]) {
      if (Array.isArray(obj[field])) {
        obj[field] = (obj[field] as unknown[]).map((item) => {
          if (typeof item === "string") return item;
          if (typeof item === "object" && item !== null) {
            const o = item as Record<string, unknown>;
            if (o.name && o.description) return `${o.name}: ${o.description}`;
            if (o.name) return String(o.name);
            if (o.value) return String(o.value);
          }
          return String(item);
        });
      }
    }

    // Fix technologies arrays inside workExperience and projects
    for (const field of ["workExperience", "projects"]) {
      if (Array.isArray(obj[field])) {
        obj[field] = (obj[field] as Record<string, unknown>[]).map((entry) => {
          if (Array.isArray(entry.technologies)) {
            entry.technologies = entry.technologies.map((t: unknown) => {
              if (typeof t === "string") return t;
              if (typeof t === "object" && t !== null) {
                const o = t as Record<string, unknown>;
                return String(o.name ?? o.value ?? JSON.stringify(t));
              }
              return String(t);
            });
          }
          // Fix range.current missing
          if (entry.range && typeof entry.range === "object") {
            const r = entry.range as Record<string, unknown>;
            if (r.current === undefined || r.current === null) r.current = false;
            if (r.end === "Present") r.current = true;
          }
          return entry;
        });
      }
    }
  }

  return obj;
}
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new OllamaError(`Ollama call timed out after ${ms}ms`)), ms);
    p.then(v => { clearTimeout(t); resolve(v); })
     .catch(e => { clearTimeout(t); reject(e); });
  });
}

function truncate(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n)}…` : s;
}