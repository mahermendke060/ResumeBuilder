# ApplyPilot India — API Routes

All routes run on the Node runtime, validate auth via `requireUserId()`, and return JSON unless noted. Failures are mapped to HTTP status codes consistently:
- `400` — invalid input (Zod issue list returned in `issues`).
- `401` — no session.
- `404` — resource missing or not owned.
- `409` — precondition not met (e.g. JD not parsed yet) or unique-constraint violation.
- `502` — upstream Ollama failure.
- `500` — unexpected.

## Auth

| Method | Path | Body / Query | Notes |
|---|---|---|---|
| POST | `/api/auth/signup` | `{ email, password, name? }` | Creates `User` + `UserProfile` shell. 409 on duplicate email. |
| GET/POST | `/api/auth/[...nextauth]` | — | NextAuth v5 catch-all (signin, signout, csrf, session). |

## Resume

| Method | Path | Body / Query | Notes |
|---|---|---|---|
| POST | `/api/resume/upload` | multipart `file` + `primary` | PDF/DOCX. Extracts text and persists. 415/413 on bad type/size. |
| POST | `/api/resume/parse` | `{ resumeId }` | LLM parse → upsert `ParsedResumeProfile` → embed (best-effort). |
| POST | `/api/resume/generate-tailored` | `{ jobId, resumeId?, label? }` | Generates tailored version with grounding guard. Returns the version + `stripped[]`. |
| GET | `/api/resume/version/[id]/export?format=pdf\|docx` | — | Exports approved version. 409 if not approved. |

## Jobs

| Method | Path | Body / Query | Notes |
|---|---|---|---|
| POST | `/api/jobs/create` | `{ company, title, location?, jobUrl?, rawDescription }` | Creates job row. No LLM call. |
| POST | `/api/jobs/parse` | `{ jobId }` | LLM parse JD → upsert `ParsedJobDescription` → embed (best-effort). |
| POST | `/api/jobs/analyze` | `{ jobId, resumeId? }` | Orchestrator: parse-on-demand + score + gap, persists `JobAnalysis`. |

## Match

| Method | Path | Body / Query | Notes |
|---|---|---|---|
| POST | `/api/match/score` | `{ jobId, resumeId? }` | Lower-level rescore — both sides must already be parsed. Creates a new `JobAnalysis`. |
| GET | `/api/match/score?jobId=...&resumeId=...` | — | Latest analysis for a `(jobId, resumeId)` pair. |

## Outreach

| Method | Path | Body / Query | Notes |
|---|---|---|---|
| POST | `/api/messages/recruiter` | `{ jobId, resumeId? }` | Generates LinkedIn note + DM + email in one transaction. |
| POST | `/api/cover-letter/generate` | `{ jobId, resumeId? }` | Generates a 250–300 word cover letter; recomputes word count. |

## Applications (tracker)

| Method | Path | Body / Query | Notes |
|---|---|---|---|
| GET | `/api/applications` | `?status=&q=&limit=&offset=` | Paginated list with status/title/company filters. |
| POST | `/api/applications` | `{ jobId, resumeVersionId?, status?, appliedAt?, followUpAt?, notes? }` | Auto-pulls latest `matchScore`. 409 with `existing.id` if already tracked. |
| GET | `/api/applications/[id]` | — | Single row with job + resumeVersion joined. |
| PATCH | `/api/applications/[id]` | partial `{ status?, ... }` | Auto-stamps `appliedAt` on first transition into `APPLIED`. |
| DELETE | `/api/applications/[id]` | — | Returns 204. |

## Dashboard / Recommendations

| Method | Path | Body / Query | Notes |
|---|---|---|---|
| GET | `/api/dashboard` | — | Aggregated stats, recent matches, today's recommendations. |
| POST | `/api/recommendations/rank` | `{ candidatePoolSize?, finalLimit?, resumeId? }` | Cosine candidate pool → fast-model rerank → blended score. Idempotent per `(userId, forDate)`. |

## Conventions

- Body parsing is wrapped in `safeJson()` to avoid 500s on empty/malformed JSON.
- Every route that consumes parsed JSON from the DB **re-validates with Zod** before trusting it (defense against schema drift / hand-edits).
- Ollama failures (`OllamaError`) → 502; embedding failures are non-fatal and surfaced via `embedWarning` instead of a non-2xx.
