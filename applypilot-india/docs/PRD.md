# ApplyPilot India — Product Requirements (MVP)

## Mission
India-first AI Job Application Copilot that helps candidates apply faster and honestly — no fabrication, all AI runs locally on the user's machine.

## Personas
- **The active applier** (3–8 yrs exp): applies to 5–20 roles a week, wants ATS-aligned resumes and a tracker.
- **The career switcher**: needs to surface transferable skills truthfully, gauge fit, and identify learning gaps.
- **The early-career grad**: wants outreach templates and a structured way to think about each application.

## MVP Scope
1. Auth (email + password, local).
2. Resume upload (PDF/DOCX) → text extraction → LLM-parsed structured profile → user approval.
3. Manual job-description paste with company/title/link metadata.
4. Match analysis: overall score (0–100) with weighted breakdown across 7 components.
5. Keyword gap analysis with honest learning-gap surfacing.
6. Tailored resume generation (grounded — uses *only* facts from the source resume).
7. Recruiter outreach pack: LinkedIn note (≤300 chars), recruiter DM, email subject + body.
8. Cover letter (250–300 words target).
9. Application tracker with 7 statuses + follow-up dates.
10. Daily job recommendations using pgvector + LLM rerank.
11. DOCX/PDF export of approved tailored resumes.

## Out of Scope (MVP)
- LinkedIn / Naukri scraping (manual paste only).
- Multi-user / team features.
- Password reset / email flows.
- Public deployment hardening (rate limiting, audit logs).
- Mobile app.

## Non-negotiable Rules
- **No fabrication.** Tailored resumes must trace every claim back to the source. Server enforces this with a grounding guard.
- **User approval required.** Every generated artefact (tailored resume, messages, cover letter) requires explicit approval before export/send.
- **Local AI only.** Ollama is the sole inference provider. No OpenAI / Anthropic / Google APIs.
- **India-first.** Currency hints, city defaults, Indian phone validation, "₹ LPA" placeholders, en-IN date formatting.

## Success Metrics (post-MVP)
- Time from "paste JD" to "see match score" < 30 seconds on commodity hardware.
- ≥80% of generated tailored resumes pass the grounding guard with zero stripped items.
- ≥70% of LinkedIn connection notes under 300 chars on first generation.
