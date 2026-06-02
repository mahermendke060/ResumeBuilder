import NextAuth, { type DefaultSession } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";

// ─── Type augmentation ───────────────────────────────────────
// Make `session.user.id` strongly typed everywhere NextAuth is consumed.

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
    } & DefaultSession["user"];
  }
  interface User {
    id?: string;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    sub?: string;
  }
}

// ─── Credentials schema ──────────────────────────────────────

const CredentialsSchema = z.object({
  email:    z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

// ─── NextAuth v5 config ──────────────────────────────────────

export const { auth, handlers, signIn, signOut } = NextAuth({
  session: { strategy: "jwt" },

  pages: {
    signIn: "/login",
    newUser: "/signup",
    error: "/login",
  },

  providers: [
    Credentials({
      name: "Email + Password",
      credentials: {
        email:    { label: "Email",    type: "email" },
        password: { label: "Password", type: "password" },
      },
      authorize: async (raw) => {
        const parsed = CredentialsSchema.safeParse(raw);
        if (!parsed.success) return null;

        const user = await prisma.user.findUnique({
          where: { email: parsed.data.email },
          select: { id: true, email: true, name: true, passwordHash: true },
        });
        if (!user) return null;

        const ok = await bcrypt.compare(parsed.data.password, user.passwordHash);
        if (!ok) return null;

        return { id: user.id, email: user.email, name: user.name ?? undefined };
      },
    }),
  ],

  callbacks: {
    // Persist the user id into the JWT on sign-in.
    jwt: async ({ token, user }) => {
      if (user?.id) token.sub = user.id;
      return token;
    },
    // Surface the id on the session object every read.
    session: async ({ session, token }) => {
      if (session.user && token.sub) {
        session.user.id = token.sub;
      }
      return session;
    },
  },

  // Note: secret is read from AUTH_SECRET env automatically in NextAuth v5.
});
