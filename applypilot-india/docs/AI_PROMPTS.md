# ApplyPilot India — AI Prompts

All prompts live in [`/lib/ai/prompts.ts`](../lib/ai/prompts.ts). Every model call goes through [`callOllama()`](../lib/ai/ollamaService.ts) which forces JSON mode, validates with Zod, and retries once on failure with the validation error fed back into the prompt.

## CORE_RULES (prefixed to every system prompt)

```
You are ApplyPilot India, an India-market job-application assistant.
Rules:
- Output ONLY valid JSON. No prose, no markdown, no comments.
- Never invent skills, companies, dates, degrees, certifications, salary, or experience.
- If a field is unknown, use null or an empty array.
- Use plain text values; no emojis, no decorative characters.
- Tone: professional, concise, India-friendly.
```

## Model + temperature matrix

| Task | Model tier | Temperature | Schema |
|---|---|---|---|
| Resume parsing | main (qwen3:14b) | 0   | `ParsedResumeSchema` |
| Job parsing | main | 0   | `ParsedJobSchema` |
| Match score signals | main | 0   | `MatchScoreSchema` |
| Keyword gap | main | 0   | `KeywordGapSchema` |
| Tailored resume | main | 0.2 | `TailoredResumeSchema` |
| Recruiter messages | fast (qwen3:8b) | 0.4 | `RecruiterMessageSchema` |
| Cover letter | fast | 0.4 | `CoverLetterSchema` |
| Job ranking | fast | 0   | `JobRankSchema` |

Embeddings use `mxbai-embed-large` (1024 dims). Resume and JD are serialized into deterministic strings (`resumeEmbedText` / `jobEmbedText` in `ollamaService.ts`) before embedding.

## Prompt design notes

- **Schema sketches inlined as compact JSON** instead of full JSON Schema. Qwen3 follows them reliably under `format: "json"` and burns far fewer tokens than verbose schemas.
- **Inputs serialized via `JSON.stringify` (no whitespace)** when feeding parsed data back into prompts — saves ~30% input tokens vs pretty-printed.
- **Hard caps in the schemas** (LinkedIn ≤300 chars, cover letter 150–350 words). Belt-and-suspenders alongside the JSON-mode behavior.
- **Tailored-resume prompt enforces grounding** at three layers:
  1. System rules: "ONLY information already in the source resume."
  2. Schema: `groundingNotes.skillsRefusedAsLearningGap` echoed back.
  3. Server-side guard (`enforceGrounding`) strips anything that doesn't trace back to allowed tokens.
- **Resume + JD raw text trimmed at the prompt boundary** (`trimRaw` 18000 chars resume / 12000 chars JD) to fit within context with comfortable headroom.
- **`trimJobForRank`** strips JDs to fit-relevant fields when ranking many at once — lets us pass 50+ jobs in a single call.

## Retry behavior

`callOllama` runs at most `OLLAMA_MAX_RETRIES + 1` attempts (default 3). On Zod failure or non-JSON output, the next attempt prepends:

```
Previous response was invalid: <issues>
Raw: <truncated>
Return ONLY valid JSON matching the required schema.
```

`safeJsonParse` falls back to extracting the largest `{...}` / `[...]` block when the model leaks fences or prose — common with smaller quantizations.

## Tuning

- Slow first response is normal — Ollama loads the model into memory on first call. Keep `qwen3:14b` warm if you generate analyses regularly.
- For machines with <16GB RAM, switch `OLLAMA_MAIN_MODEL` to `qwen3:8b`. Quality drops on tailored-resume tasks but stays acceptable for parsing/scoring.
- Increase `OLLAMA_TIMEOUT_MAIN_MS` if you see frequent `Ollama call timed out` errors on large JDs.
