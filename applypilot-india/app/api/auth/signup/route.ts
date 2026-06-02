import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { PASSWORD_RULES } from "@/lib/utils/validators";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BCRYPT_ROUNDS = 12;

const SignupSchema = z.object({
  email:    z.string().trim().toLowerCase().email().max(254),
  password: z.string()
    .min(PASSWORD_RULES.minLength, `Password must be at least ${PASSWORD_RULES.minLength} characters.`)
    .max(200)
    .refine(v => /[A-Za-z]/.test(v), "Password must include a letter.")
    .refine(v => /\d/.test(v),       "Password must include a number."),
  name:     z.string().trim().min(1).max(120).optional(),
});

export async function POST(req: Request) {
  const body = SignupSchema.safeParse(await safeJson(req));
  if (!body.success) {
    return NextResponse.json(
      { error: "Invalid signup data", issues: body.error.issues },
      { status: 400 },
    );
  }

  const passwordHash = await bcrypt.hash(body.data.password, BCRYPT_ROUNDS);

  try {
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email:        body.data.email,
          name:         body.data.name ?? null,
          passwordHash,
        },
        select: { id: true, email: true, name: true, createdAt: true },
      });
      // Always create a UserProfile shell so dashboard "completeness" can populate.
      await tx.userProfile.create({ data: { userId: created.id } });
      return created;
    });

    return NextResponse.json({ user }, { status: 201 });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      // Unique constraint on User.email.
      return NextResponse.json({ error: "An account with this email already exists." }, { status: 409 });
    }
    return NextResponse.json({ error: "Failed to create account" }, { status: 500 });
  }
}

async function safeJson(req: Request): Promise<unknown> {
  try { return await req.json(); } catch { return {}; }
}
