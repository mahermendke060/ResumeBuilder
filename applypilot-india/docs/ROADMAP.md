# ApplyPilot India — Roadmap

## v0.1 — MVP (this release)
- Auth (email + password, JWT sessions).
- Resume upload, parse, edit, approve.
- Manual job-description paste.
- Match scoring (7 components, deterministic weights, pgvector cosine).
- Honest keyword gap with learning gaps.
- Tailored resume with server-side grounding guard.
- Recruiter outreach pack: LinkedIn note, DM, email, cover letter.
- Application tracker with 7 statuses + follow-up reminders.
- Daily job recommendations (cosine retrieve + LLM rerank).
- DOCX/PDF export of approved tailored resumes.

## v0.2 — Polish
- Inline editor for full work-experience / project sections.
- Resume version diff view (v1 vs v2 side-by-side).
- "Why this score?" expandable rationale per component.
- Toast on cosine fallback so the user knows the LLM rerank failed.
- Public read-only resume share link (signed URL, no auth).
- Save the user's preferred export format default (DOCX vs PDF).

## v0.3 — Quality of life
- Multi-resume management UI (currently uploaded list, switch primary).
- Bulk job paste — paste multiple JDs separated by `---` and analyze each.
- Application notes with markdown.
- Calendar export (.ics) for follow-up dates.
- Keyboard shortcuts on the dashboard (`g d`, `g a`, `n j`).

## v0.4 — Smarter AI
- Per-resume embedding cache busted by content hash (currently re-embeds on every save).
- Reranker on retrieval results when the candidate pool is large.
- Self-grading loop: model proposes a score, then re-checks against rubric.
- Optional human-in-the-loop "explain why this bullet was rewritten."

## v1.0 — Production hardening
- Rate limiting on `/api/auth/signup` and AI routes.
- Background queue for parsing/embedding (currently synchronous).
- Audit log table for every AI call (cost, tokens, retries).
- Dockerfile + docker-compose with bundled Ollama + Postgres.
- Health-check endpoint and structured logs.
- Postgres backups documentation.

## Explicitly out of scope
- LinkedIn / Naukri scraping. Manual paste stays the primary flow — respects ToS, keeps the system local.
- Cloud LLM fallback. The local-first promise is part of the product, not a stopgap.
- "Auto-apply" features. Approval gates are by design.

## Known limitations
- Image-only PDFs cannot be parsed (no OCR yet).
- Re-ranking 50+ jobs in one call may exceed `qwen3:8b`'s 4k context.
- Cosine similarity treats all 1024 dims equally — domain-specific reranking would improve fit detection further.
- pgvector exact search (no IVFFLAT/HNSW index) — fine up to ~50k embeddings on a laptop, plan for an index when scaling.
