# ApplyPilot India — Architecture

## Layered overview
```
┌──────────────────────────────────────────────────────────────┐
│                     Browser (RSC + client)                   │
└─────────────────┬────────────────────────────────┬───────────┘
                  │ HTTPS / Server Actions         │
┌─────────────────▼─────────────────┐  ┌───────────▼──────────┐
│   Next.js App Router (Node)       │  │   Auth (NextAuth v5) │
│   • route handlers (/api/*)       │  │   credentials + JWT  │
│   • server components             │  └───────────┬──────────┘
│   • server actions                │              │
└──────┬──────────────┬──────────────┘              │
       │              │                             │
       │              ▼                             │
       │    ┌──────────────────────┐                │
       │    │  AI layer            │                │
       │    │  /lib/ai/*           │                │
       │    │  ollamaService       │                │
       │    │  prompts             │                │
       │    │  schemas (Zod)       │                │
       │    │  scoring             │                │
       │    │  embeddings          │                │
       │    └────────────┬─────────┘                │
       │                 │ HTTP                     │
       │       ┌─────────▼────────┐                 │
       │       │  Ollama (local)  │                 │
       │       │  qwen3:14b/8b    │                 │
       │       │  mxbai-embed-large│                │
       │       └──────────────────┘                 │
       │                                            │
       ▼                                            ▼
┌─────────────────────────────────────────────────────────┐
│  PostgreSQL + pgvector  (Prisma client)                 │
│  Users, Resumes, Jobs, Analyses, Versions, Applications │
│  Embeddings (1024-dim vectors, cosine ops via <=>)      │
└─────────────────────────────────────────────────────────┘
```

## Key modules

### `/lib/ai/`
- **`ollamaService.ts`** — typed wrapper around the Ollama Node SDK. JSON mode + Zod parse + retry-on-invalid. Exposes 10 high-level functions (parse resume, parse JD, score, gap, tailored, messages, cover letter, embeddings, rank).
- **`prompts.ts`** — compact `{system, user}` prompt builders. Single `CORE_RULES` prefix enforces no-fabrication / India-friendly / JSON-only.
- **`schemas.ts`** — strict Zod schemas for every AI output. Zod-inferred TS types are exported for the rest of the app.
- **`scoring.ts`** — deterministic weighted final score from LLM signals + pgvector cosine. Weights: 30/20/20/10/10/5/5.
- **`embeddings.ts`** — pgvector serialization, cosine math, raw-SQL upserts (Prisma can't write `vector(1024)`).

### `/lib/resume/`
- **`extractText.ts`** — PDF (`pdf-parse`) + DOCX (`mammoth`) text extraction with normalized whitespace and friendly error messages.
- **`generateDocx.ts`** — ATS-friendly Word document via the `docx` library.
- **`generatePdf.ts`** — single-column PDF via `pdf-lib`. No tables, no icons.

### `/app/api/*`
Three classes of endpoints:
1. **Resource CRUD** — applications, resume CRUD-like flows.
2. **AI orchestrators** — `/jobs/analyze` runs parse + score + gap in one shot.
3. **Specialized AI** — `/match/score`, `/messages/recruiter`, `/cover-letter/generate`, `/recommendations/rank`.

Server actions (inline in pages under `/app/(dashboard)/*`) handle in-page mutations — they bypass HTTP/auth re-checks for performance and use Prisma directly.

### `/app/(dashboard)/*`
Auth-gated route group. Layout enforces session via NextAuth's `auth()`. Pages are mostly server components; client islands only where strictly needed (file pickers, copy-to-clipboard, form state).

## Data-flow cheatsheets

### Resume pipeline
```
[upload form] → /api/resume/upload (extract text, persist)
              → /api/resume/parse (LLM → Zod → upsert ParsedResumeProfile, embed)
              → user reviews + approves on /resume/[id]
```

### Job-and-match pipeline
```
[paste JD]   → /api/jobs/create
             → /api/jobs/analyze (parse JD if missing, score, gap, persist JobAnalysis)
             → /match/[jobId] renders breakdown
             → "Tailor resume" → server action creates ResumeVersion
             → user approves → /api/resume/version/[id]/export → DOCX/PDF
```

### Recommendations
```
DailyJobRecommendation rows are produced by /api/recommendations/rank:
  pgvector candidate-pool (cosine) → fast-model rerank → blended score → upsert per (userId, jobId, forDate)
```

## Trust boundaries
- **Server validates everything from the LLM** with Zod. The DB never sees unvalidated AI output.
- **Server validates user-supplied edits** with the same schemas.
- **Grounding guard** runs server-side after tailoring; any skill not in the source resume's allowed token set is stripped and surfaced.
- **Auth** is checked at the route handler / layout level. Page-local server actions re-check ownership before any DB write.

## Tech choices
- Next.js 15 App Router, React 19 RC.
- Postgres 15+ with pgvector extension.
- Ollama for local inference; no cloud LLM dependencies.
- Tailwind + shadcn/ui design tokens via CSS variables.
- bcryptjs for password hashing (works on Windows without native build).
