import { handlers } from "@/lib/auth/auth";

export const runtime = "nodejs";   // bcryptjs + Prisma need Node, not Edge.

export const { GET, POST } = handlers;
