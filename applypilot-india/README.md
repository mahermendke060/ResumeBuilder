# ApplyPilot India

> India-first AI Job Application Copilot. Match scoring, tailored resumes, recruiter messages — all running locally with Ollama. No cloud LLMs.

ApplyPilot India helps you apply faster and honestly:
1. Upload your resume (PDF / DOCX). It's parsed locally into a structured profile you review and approve.
2. Paste any job description. We extract requirements, keywords, and seniority.
3. See your match score (0–100) with a 7-component breakdown.
4. Generate a **tailored ATS-friendly resume** that uses *only* facts from your source resume — never invented.
5. Generate a recruiter outreach pack: LinkedIn note, DM, email subject + body, and a 250–300 word cover letter.
6. Track everything in a built-in tracker with follow-up reminders.

## Why local-first?

Your resume and job descriptions are sensitive. ApplyPilot runs all AI through [Ollama](https://ollama.com/) on your machine — no data leaves your computer. The architecture is intentionally split so you could swap the inference backend later, but the MVP commits to local.

## Stack

- **Next.js 15** App Router · React 19 · TypeScript
- **Tailwind CSS** + shadcn/ui design tokens
- **PostgreSQL 15+** with `pgvector` extension
- **Prisma** ORM
- **Ollama** with `qwen3:14b` (main), `qwen3:8b` (fast), `mxbai-embed-large` (embeddings, 1024 dims)
- **Zod** for every AI schema
- **NextAuth v5** (credentials + JWT)
- `pdf-parse` / `mammoth` for resume text extraction
- `docx` / `pdf-lib` for ATS exports

## Prerequisites

- Node.js 20+
- PostgreSQL 15+ with `pgvector` (`brew install pgvector` on macOS / `apt install postgresql-XX-pgvector` on Linux / use the [pgvector Docker image](https://hub.docker.com/r/pgvector/pgvector))
- [Ollama](https://ollama.com/download) installed and running on `localhost:11434`
- ~16GB RAM recommended (qwen3:14b loaded ≈ 9GB)

## Setup

```bash
# 1. Clone and install
git clone <your-fork-url> applypilot-india
cd applypilot-india
npm install

# 2. Pull Ollama models (large download — ~12GB total)
npm run ollama:pull
# or manually:
#   ollama pull qwen3:14b
#   ollama pull qwen3:8b
#   ollama pull mxbai-embed-large

# 3. Configure environment
cp .env.example .env
# Edit DATABASE_URL and AUTH_SECRET (run: openssl rand -base64 32)

# 4. Initialize the database
psql "$DATABASE_URL" -c "CREATE EXTENSION IF NOT EXISTS vector;"
psql "$DATABASE_URL" -c "CREATE EXTENSION IF NOT EXISTS pgcrypto;"
npm run db:push     # applies the Prisma schema
npm run db:seed     # creates a demo account (optional)

# 5. Run the dev server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and sign up (or log in with the seeded demo account: `demo@applypilot.local` / `demo1234`).

## Daily-use commands

```bash
npm run dev              # Start the dev server
npm run typecheck        # tsc --noEmit
npm run lint             # next lint
npm run build            # Production build
npm run db:studio        # Open Prisma Studio
npm run db:migrate       # Create + apply a new migration
npm run ollama:check     # Verify Ollama is reachable
```

## Project layout

```
applypilot-india/
├── app/
│   ├── (auth)/            # Login + signup pages
│   ├── (dashboard)/       # Auth-gated app shell
│   │   ├── dashboard/     # Stats, recent matches, daily recs
│   │   ├── resume/        # Upload + detail/editor
│   │   ├── jobs/          # Paste JD + detail
│   │   ├── match/         # Score breakdown + keyword gap
│   │   ├── resume-builder/# Tailored resume preview + export
│   │   ├── messages/      # Outreach pack + cover letter
│   │   ├── applications/  # Tracker
│   │   └── settings/      # Profile editor
│   └── api/               # Route handlers
├── lib/
│   ├── ai/                # Ollama service, prompts, schemas, scoring, embeddings
│   ├── db/prisma.ts
│   ├── resume/            # extractText, generateDocx, generatePdf
│   └── utils/             # cn, constants, validators
├── prisma/
│   ├── schema.prisma      # 13 models + 3 enums + pgvector
│   └── seed.ts
├── types/                 # Re-exports of schema-inferred types
└── docs/                  # PRD, architecture, API, prompts, roadmap
```

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the full picture, [`docs/API_ROUTES.md`](docs/API_ROUTES.md) for the API surface, and [`docs/AI_PROMPTS.md`](docs/AI_PROMPTS.md) for prompt design notes.

## Non-negotiable rules

- **No fabrication.** The tailored resume generator runs a server-side grounding guard that strips any skill/tool/technology not traceable to the source resume. What gets stripped is shown to the user as a learning gap.
- **User must approve.** Tailored resumes, messages, and cover letters all start as `approvedByUser: false`. Export is gated on approval.
- **No cloud LLMs.** Anywhere we'd be tempted to call OpenAI / Anthropic, we use Ollama instead.
- **Manual paste is the primary flow.** No LinkedIn / Naukri scraping in the MVP.

## Troubleshooting

- **`Ollama call timed out`** — increase `OLLAMA_TIMEOUT_MAIN_MS` in `.env`. The 14b model takes 10–30s on first invocation while it warms up.
- **`Cannot find module 'pdf-parse/lib/pdf-parse.js'`** — should not happen with the pinned version, but if it does, ensure `serverExternalPackages: ["pdf-parse"]` is still in `next.config.ts`.
- **`relation "Embedding" does not exist`** — you skipped `npm run db:push` or the pgvector extension wasn't installed before push.
- **Image-only PDFs** — extraction returns "PDF appears to be image-based or empty." There's no OCR in the MVP. Convert to a text-based PDF first.

## License

MIT — see [LICENSE](LICENSE) (add as needed for your fork).

## Acknowledgments

Built with [Ollama](https://ollama.com), [Qwen3](https://qwenlm.github.io/), [mxbai-embed-large](https://huggingface.co/mixedbread-ai/mxbai-embed-large-v1), [Next.js](https://nextjs.org), [Prisma](https://www.prisma.io), and [pgvector](https://github.com/pgvector/pgvector).
