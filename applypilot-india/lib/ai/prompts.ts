// lib/ai/prompts.ts
import type { ParsedResume, ParsedJob, KeywordGap } from "./schemas";

// Compact, token-aware prompts. Each returns {system, user}.
// Models are run in JSON mode — never instruct "wrap in code fences".

interface PromptPair { system: string; user: string; }

const CORE_RULES = `You are ApplyPilot India, an India-market job-application assistant.
Rules:
- Output ONLY valid JSON. No prose, no markdown, no comments.
- Never invent skills, companies, dates, degrees, certifications, salary, or experience.
- If a field is unknown, use null or an empty array.
- Use plain text values; no emojis, no decorative characters.
- Tone: professional, concise, India-friendly.`;

// ─── FAST VERSION for quicker parsing ─────────────────────────

export function parseResumeFast(rawText: string): PromptPair {
  const shortText = rawText.length > 3000 ? rawText.substring(0, 3000) : rawText;
  return {
    system: `Extract resume data into JSON. Use empty values if not found. Return ONLY JSON. No markdown, no explanations.`,
    user: `Extract from this resume:

${shortText}

Return ONLY this JSON structure (use null for missing fields, [] for missing arrays):

{
  "contact": {
    "fullName": "",
    "email": "",
    "phone": "",
    "location": "",
    "linkedin": "",
    "github": "",
    "portfolio": null
  },
  "summary": "",
  "yearsExperience": 0,
  "skills": [],
  "tools": [],
  "workExperience": [
    {
      "company": "",
      "title": "",
      "location": "",
      "range": {"start": "", "end": "", "current": false},
      "bullets": [],
      "technologies": []
    }
  ],
  "projects": [
    {
      "name": "",
      "description": "",
      "technologies": [],
      "link": null,
      "bullets": []
    }
  ],
  "education": [
    {
      "institution": "",
      "degree": "",
      "field": "",
      "range": {"start": "", "end": "", "current": false},
      "grade": ""
    }
  ],
  "certifications": [],
  "achievements": [],
  "languages": []
}

Use ONLY data from the resume above. Return ONLY valid JSON.`
  };
}

// ─── 1. Resume parsing ────────────────────────────────────────

function parseResume(rawText: string): PromptPair {
  return {
    system: `You are a resume parser. Output ONLY valid JSON. No prose, no markdown, no comments. Never invent data. Use null for missing fields, [] for missing arrays.`,

    user: `Extract resume data into this exact JSON. Use ONLY information from the resume text. Dates as "YYYY-MM" or "YYYY". For current roles set current:true and end:"Present".

{
  "contact": {"fullName":null,"email":null,"phone":null,"location":null,"linkedin":null,"github":null,"portfolio":null},
  "summary": null,
  "yearsExperience": null,
  "skills": [],
  "tools": [],
  "workExperience": [{"company":"","title":"","location":null,"range":{"start":null,"end":null,"current":false},"bullets":[],"technologies":[]}],
  "projects": [{"name":"","description":null,"technologies":[],"link":null,"bullets":[]}],
  "education": [{"institution":"","degree":"","field":"","range":{"start":null,"end":null,"current":false},"grade":null}],
  "certifications": [],
  "achievements": [],
  "languages": []
}

RESUME:
${trimRaw(rawText, 3000)}

Return ONLY the JSON object.`,
  };
}

// ─── 2. Job parsing ──────────────────────────────────────────

function parseJob(rawJd: string, hints?: { company?: string; title?: string }): PromptPair {
  const hintLine = hints && (hints.company || hints.title)
    ? `\nUser-provided hints: company="${hints.company ?? ""}", title="${hints.title ?? ""}". Prefer these when the JD is ambiguous.`
    : "";
  return {
    system: `${CORE_RULES}\nTask: extract a structured job description.`,
    user: `Extract the JD as JSON:
title, company, location,
workMode (onsite|hybrid|remote|unspecified),
employmentType (full_time|part_time|contract|internship|unspecified),
seniority (intern|junior|mid|senior|lead|manager|director|unspecified),
yearsExperienceMin, yearsExperienceMax,
requiredSkills[], preferredSkills[], tools[], keywords[],
responsibilities[], qualifications[], educationRequirements[], certifications[],
benefits[], domain.

Distinguish "must-have" vs "nice-to-have". Keywords[] are short ATS phrases (skills, tools, methods, certifications).${hintLine}

Job description:
"""
${trimRaw(rawJd, 12000)}
"""`,
  };
}

// ─── 3. Match scoring (LLM signals; final score in scoring.ts) ─

function matchScore(resume: ParsedResume, job: ParsedJob): PromptPair {
  return {
    system: `${CORE_RULES}\nTask: score how well the resume matches the JD. Return signals only — do NOT compute a final overall score.`,
    user: `Compare the resume against the JD and return JSON:
{
 requiredSkills:{score:0-100,matched[],missing[]},
 keywords:{score:0-100,matched[],missing[]},
 experience:{score:0-100,candidateYears,requiredYears,note},
 roleAlignment:{score:0-100,note},
 semanticSimilarity:{score:0-100},
 educationCertifications:{score:0-100,note},
 locationPreference:{score:0-100,note},
 rationale (string, <=600 chars)
}

Scoring:
- Match a skill only if clearly evidenced in resume text.
- Penalize missing must-have skills more than missing nice-to-haves.
- For experience: candidateYears from resume, requiredYears from JD; score 100 when candidate>=required, lower proportionally otherwise.
- For location: 100 if same city/state or remote-allowed; 50 if same country; lower otherwise.

RESUME:
${jsonCompact(resume)}

JOB:
${jsonCompact(job)}`,
  };
}

// ─── 4. Keyword gap ──────────────────────────────────────────

function keywordGap(resume: ParsedResume, job: ParsedJob): PromptPair {
  return {
    system: `${CORE_RULES}\nTask: produce an honest keyword gap analysis. Never imply the user should add unsupported claims to the resume.`,
    user: `Return JSON:
{
 matchedKeywords[], missingKeywords[],
 importantMissingSkills[], toolsMissing[],
 learningGaps[]{topic,why,suggestion},
 honestSuggestions[]
}

Rules:
- A keyword is "matched" only if the resume clearly evidences it.
- "missingKeywords" = appear in JD but not in resume.
- "importantMissingSkills" = JD must-haves missing from resume.
- "learningGaps" = skills the user should learn (not fabricate).
- "honestSuggestions" = phrasing/structure tips that respect existing facts.

RESUME:
${jsonCompact(resume)}

JOB:
${jsonCompact(job)}`,
  };
}

// ─── 5. Tailored resume (grounded) ───────────────────────────

function tailoredResume(resume: ParsedResume, job: ParsedJob, gap: KeywordGap): PromptPair {
  return {
    system: `${CORE_RULES}
Task: rewrite the candidate's resume tailored to this JD, using ONLY information already in the source resume.
Hard rules:
- Do NOT add skills, tools, companies, titles, dates, projects, certifications, or metrics not in the source resume.
- You MAY reorder, rephrase, surface relevant content, and align terminology with the JD when the underlying fact exists.
- If the JD wants a skill the resume lacks, do NOT add it. List it under groundingNotes.skillsRefusedAsLearningGap.
- ATS-friendly only: no tables, columns, icons, or special characters.`,
    user: `Return JSON:
{
 contact{...same as source},
 professionalSummary (3-4 sentences, plain text),
 keySkills[] (prioritized, JD-aligned, source-only),
 toolsAndTechnologies[],
 workExperience[]{company,title,location,range{start,end,current},bullets[]},
 projects[]{name,description,technologies[],bullets[]},
 education[], certifications[], achievements[],
 groundingNotes{skillsAddedFromResume[],skillsRefusedAsLearningGap[]}
}

Rewriting bullets:
- Start with strong verb, include impact/metric ONLY if present in source.
- Keep tense consistent (past for prior roles, present for current).
- Aim for 2-5 bullets per role.

SOURCE RESUME (the only allowed source of facts):
${jsonCompact(resume)}

JOB:
${jsonCompact(job)}

KEYWORD GAP (informational; do not fabricate from this):
${jsonCompact(gap)}`,
  };
}

// ─── 6. Recruiter message bundle ─────────────────────────────

function recruiterMessage(resume: ParsedResume, job: ParsedJob, candidateName?: string): PromptPair {
  const name = candidateName || resume.contact?.fullName || "the candidate";
  return {
    system: `${CORE_RULES}
Task: write outreach messages from ${name} to a recruiter for the role.
Tone: professional, polite, India-friendly, not desperate, no emojis, no clichés ("ninja", "rockstar"). Use real facts from the resume only.`,
    user: `Return JSON:
{
 linkedinConnection:{body},     // <=300 chars, no greeting padding, mention role + 1 relevant strength
 recruiterDm:{body},            // 4-6 short lines, ends with a clear ask
 email:{subject,body}           // subject <=80 chars; body 120-220 words, plain text, signed with the candidate's name
}

Constraints:
- Reference 1-2 concrete strengths from the resume that match the JD.
- Mention the role title and company.
- No fake claims, no salary discussion, no "I am the perfect fit" fluff.

RESUME (facts):
${jsonCompact(resume)}

JOB:
${jsonCompact(job)}`,
  };
}

// ─── 7. Cover letter ─────────────────────────────────────────

function coverLetter(resume: ParsedResume, job: ParsedJob, candidateName?: string): PromptPair {
  const name = candidateName || resume.contact?.fullName || "the candidate";
  return {
    system: `${CORE_RULES}
Task: write a role-specific cover letter from ${name}.
Hard rules: 250-300 words. Plain prose paragraphs. No bullet points. No fabrication. No salary. No generic templates.`,
    user: `Return JSON:
{
 body: string,        // 250-300 words, 3-4 paragraphs, signed with the candidate's name
 wordCount: number    // computed by you, integer
}

Structure:
1. Opening — role + company + 1 line of authentic interest.
2. Middle 1-2 paragraphs — concrete experience that maps to JD must-haves (use only resume facts).
3. Closing — availability + polite call to action.

RESUME:
${jsonCompact(resume)}

JOB:
${jsonCompact(job)}`,
  };
}

// ─── 8. Job ranking (recommendations) ────────────────────────

function jobRanking(resume: ParsedResume, jobs: Array<{ id: string; parsed: ParsedJob }>): PromptPair {
  return {
    system: `${CORE_RULES}\nTask: rank candidate jobs for this resume by fit.`,
    user: `Return JSON:
{
 rankings[]{ jobId, rankScore (0..1), reason (<=200 chars) }
}
Use only evidence in the resume. Higher rankScore = better fit.

RESUME:
${jsonCompact(resume)}

JOBS:
${jsonCompact(jobs.map(j => ({ id: j.id, ...trimJobForRank(j.parsed) })))}`,
  };
}

// ─── Helpers ─────────────────────────────────────────────────

function jsonCompact(obj: unknown): string {
  return JSON.stringify(obj);
}

function trimRaw(s: string, max: number): string {
  if (!s) return "";
  return s.length > max ? `${s.slice(0, max)}\n[...truncated]` : s;
}

function trimJobForRank(j: ParsedJob) {
  return {
    title: j.title,
    company: j.company,
    location: j.location,
    workMode: j.workMode,
    seniority: j.seniority,
    requiredSkills: j.requiredSkills.slice(0, 12),
    preferredSkills: j.preferredSkills.slice(0, 8),
    domain: j.domain,
  };
}

// Export all prompts
export const Prompts = {
  parseResume,
  parseResumeFast,
  parseJob,
  matchScore,
  keywordGap,
  tailoredResume,
  recruiterMessage,
  coverLetter,
  jobRanking,
};