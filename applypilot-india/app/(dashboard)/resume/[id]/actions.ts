"use server";


import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db/prisma";
import { requireUserId } from "@/lib/auth/session";
import { ParsedResumeSchema, type ParsedResume } from "@/lib/ai/schemas";
import { parseResumeWithOllama } from "@/lib/ai/ollamaService";
import { embedAndStoreResume } from "@/lib/ai/embeddings";

const MAIN_MODEL = process.env.OLLAMA_MAIN_MODEL ?? "llama3.2:3b";

interface ActionResult {
  ok: boolean;
  error?: string;
}

/** Save user-edited profile data + (optionally) approve it. */
export async function saveProfileAction(
  resumeId: string,
  data: ParsedResume,
  approve: boolean,
): Promise<ActionResult> {
  let userId: string;
  try {
    userId = await requireUserId();
  } catch {
    return { ok: false, error: "Unauthorized" };
  }

  // Validate the user-supplied object against the same schema the LLM output goes through.
  const parsed = ParsedResumeSchema.safeParse(data);
  if (!parsed.success) {
    return { ok: false, error: "Profile data is invalid." };
  }

  // Confirm ownership.
  const owns = await prisma.resume.findFirst({
    where: { id: resumeId, userId },
    select: { id: true },
  });
  if (!owns) return { ok: false, error: "Resume not found" };

  await prisma.parsedResumeProfile.update({
    where: { resumeId },
    data: {
      data: parsed.data,
      approvedByUser: approve,
    },
  });

  // Re-embed the updated profile (best-effort).
  try {
    await embedAndStoreResume({ userId, resumeId, parsed: parsed.data });
  } catch {
    /* non-fatal — recommendations will refresh on next embed cycle */
  }

  revalidatePath(`/resume/${resumeId}`);
  revalidatePath("/dashboard");
  return { ok: true };
}

/** Re-run the LLM parser on the stored raw text. Always sets approvedByUser:false. */
export async function reparseProfileAction(resumeId: string): Promise<ActionResult> {
  let userId: string;
  try {
    userId = await requireUserId();
  } catch {
    return { ok: false, error: "Unauthorized" };
  }

  const resume = await prisma.resume.findFirst({
    where: { id: resumeId, userId },
    select: { id: true, rawText: true },
  });
  if (!resume?.rawText?.trim()) return { ok: false, error: "Resume text unavailable" };

  let parsed: ParsedResume;
  try {
    parsed = await parseResumeWithOllama(resume.rawText);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Parsing failed" };
  }

  await prisma.parsedResumeProfile.upsert({
    where: { resumeId },
    update: { data: parsed, modelUsed: MAIN_MODEL, approvedByUser: false },
    create: { resumeId, data: parsed, modelUsed: MAIN_MODEL },
  });

  try {
    await embedAndStoreResume({ userId, resumeId, parsed });
  } catch {
    /* non-fatal */
  }

  revalidatePath(`/resume/${resumeId}`);
  return { ok: true };
}
