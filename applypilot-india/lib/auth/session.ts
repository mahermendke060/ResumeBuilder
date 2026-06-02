import { auth } from "./auth";

// Auth-not-authenticated marker. Distinguishable from generic Errors so
// route handlers can return 401 cleanly:
//
//   try { userId = await requireUserId(); }
//   catch (err) {
//     if (err instanceof UnauthorizedError) return NextResponse.json(..., { status: 401 });
//     throw err;
//   }
export class UnauthorizedError extends Error {
  constructor(message = "Unauthorized") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

/** Returns the current user's id or null. Use in code paths where being
 *  unauthenticated is a valid state (landing page, public reads). */
export async function getCurrentUserId(): Promise<string | null> {
  const session = await auth();
  return session?.user?.id ?? null;
}

/** Returns the current user's id or throws UnauthorizedError. Use in
 *  every protected route handler. */
export async function requireUserId(): Promise<string> {
  const userId = await getCurrentUserId();
  if (!userId) throw new UnauthorizedError();
  return userId;
}

/** Convenience: full session for screens that need email/name too. */
export async function getCurrentSession() {
  return auth();
}
