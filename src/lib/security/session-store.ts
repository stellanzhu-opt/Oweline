import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { userSessions, users } from "@/db/schema";

const SESSION_TTL_MS = 7 * 86_400_000;
const IDLE_TTL_MS = 24 * 60 * 60_000;

export async function createUserSession(
  userId: string,
  meta: { ipHash?: string | null; userAgentHash?: string | null; mfaAt?: Date | null },
) {
  const [user] = await db
    .select({ sessionVersion: users.sessionVersion })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) throw new Error("User not found");
  const [session] = await db
    .insert(userSessions)
    .values({
      userId,
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
      ipHash: meta.ipHash ?? null,
      userAgentHash: meta.userAgentHash ?? null,
      mfaAt: meta.mfaAt ?? null,
    })
    .returning({ id: userSessions.id });
  return session.id;
}

export async function validateUserSession(input: {
  userId: string;
  sessionId: string;
  sessionVersion: number;
}) {
  const [row] = await db
    .select({
      session: userSessions,
      user: users,
    })
    .from(userSessions)
    .innerJoin(users, eq(users.id, userSessions.userId))
    .where(and(
      eq(userSessions.id, input.sessionId),
      eq(userSessions.userId, input.userId),
      isNull(userSessions.revokedAt),
      gt(userSessions.expiresAt, new Date()),
    ))
    .limit(1);
  if (!row) return null;
  if (row.user.status !== "active") return null;
  if (row.user.sessionVersion !== input.sessionVersion) return null;
  if (Date.now() - row.session.lastSeenAt.getTime() > IDLE_TTL_MS) return null;
  if (Date.now() - row.session.lastSeenAt.getTime() > 5 * 60_000) {
    await db.update(userSessions).set({ lastSeenAt: new Date() }).where(eq(userSessions.id, row.session.id));
  }
  return row;
}

export async function revokeAllSessions(userId: string) {
  await db.transaction(async (tx) => {
    await tx.update(userSessions).set({ revokedAt: new Date() }).where(eq(userSessions.userId, userId));
    await tx.update(users).set({ sessionVersion: sql`${users.sessionVersion} + 1` }).where(eq(users.id, userId));
  });
}

export async function revokeSession(sessionId: string) {
  await db.update(userSessions).set({ revokedAt: new Date() }).where(eq(userSessions.id, sessionId));
}

export async function revokeOtherSessions(userId: string, currentSessionId: string) {
  await db.update(userSessions).set({ revokedAt: new Date() }).where(and(
    eq(userSessions.userId, userId),
    isNull(userSessions.revokedAt),
    sql`${userSessions.id} <> ${currentSessionId}`,
  ));
}

export async function markSessionMfa(sessionId: string, userId: string, mfaAt = new Date()) {
  const [row] = await db
    .update(userSessions)
    .set({ mfaAt, lastSeenAt: new Date() })
    .where(and(
      eq(userSessions.id, sessionId),
      eq(userSessions.userId, userId),
      isNull(userSessions.revokedAt),
    ))
    .returning({ id: userSessions.id });
  return !!row;
}
