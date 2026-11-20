import NextAuth, { type NextAuthConfig } from "next-auth";
import type { JWT } from "next-auth/jwt";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { getReadyDb } from "@/db";
import { accounts, users } from "@/db/schema";
import { verifyPreauthToken, authenticateCredentials } from "@/lib/security/credentials";
import { createUserSession, validateUserSession } from "@/lib/security/session-store";
import { getRequestIdentity } from "@/lib/security/request";
import { getGoogleIdentity, type PendingOAuthState } from "@/lib/security/oauth";
import { GOOGLE_LINK_COOKIE } from "@/lib/security/google-oauth";
import { createLoginChallenge } from "@/lib/security/mfa";
import { recordSecurityEvent } from "@/lib/security/events";
import { verifyToken } from "@/lib/crypto";

export { DEMO_EMAIL, DEMO_PASSWORD } from "@/lib/demo-account";

const GOOGLE_PENDING_TTL_MS = 15 * 60_000;

function pendingOnly(pending: PendingOAuthState): JWT {
  return { pendingOAuth: pending } as JWT;
}

function signedLinkPayload(raw: string): {
  purpose: "google_link";
  userId: string;
  sessionId: string;
  sessionVersion: number;
} | null {
  const payload = verifyToken<{
    purpose?: string;
    userId?: string;
    sessionId?: string;
    sessionVersion?: number;
  }>(raw);
  if (payload?.purpose !== "google_link" || !payload.userId || !payload.sessionId || typeof payload.sessionVersion !== "number") {
    return null;
  }
  return {
    purpose: "google_link",
    userId: payload.userId,
    sessionId: payload.sessionId,
    sessionVersion: payload.sessionVersion,
  };
}

async function handleGoogleLink(input: {
  identity: NonNullable<ReturnType<typeof getGoogleIdentity>>;
  rawCookie: string;
  accountScope?: string;
}): Promise<string> {
  const cookieStore = await cookies();
  const payload = signedLinkPayload(input.rawCookie);
  if (!payload) {
    cookieStore.delete(GOOGLE_LINK_COOKIE);
    return "/dashboard/settings/security?error=google_link_failed";
  }

  const current = await validateUserSession({
    userId: payload.userId,
    sessionId: payload.sessionId,
    sessionVersion: payload.sessionVersion,
  });
  if (!current || current.user.status !== "active" || !current.user.emailVerifiedAt) {
    cookieStore.delete(GOOGLE_LINK_COOKIE);
    return "/dashboard/settings/security?error=google_link_failed";
  }
  if (current.user.emailNormalized !== input.identity.email) {
    cookieStore.delete(GOOGLE_LINK_COOKIE);
    return "/dashboard/settings/security?error=google_email_mismatch";
  }

  const [existing] = await (await getReadyDb())
    .select({ id: accounts.id, userId: accounts.userId })
    .from(accounts)
    .where(and(
      eq(accounts.provider, "google"),
      eq(accounts.providerAccountId, input.identity.providerAccountId),
    ))
    .limit(1);

  if (existing && existing.userId !== payload.userId) {
    cookieStore.delete(GOOGLE_LINK_COOKIE);
    return "/dashboard/settings/security?error=google_already_linked";
  }

  if (!existing) {
    await (await getReadyDb()).insert(accounts).values({
      userId: payload.userId,
      type: "oidc",
      provider: "google",
      providerAccountId: input.identity.providerAccountId,
      scope: input.accountScope ?? "openid email profile",
    });
  }

  cookieStore.delete(GOOGLE_LINK_COOKIE);
  await recordSecurityEvent({
    type: "account.google_linked",
    userId: payload.userId,
    metadata: { provider: "google" },
  });
  return "/dashboard/settings/security?google=linked";
}

const googleClientId = process.env.AUTH_GOOGLE_ID?.trim();
const googleClientSecret = process.env.AUTH_GOOGLE_SECRET?.trim();

const providers: NonNullable<NextAuthConfig["providers"]> = [
  Credentials({
    name: "Demo account",
    credentials: {
      email: { label: "Email", type: "email" },
      password: { label: "Password", type: "password" },
      preauthToken: { label: "Preauthorization", type: "text" },
      turnstileToken: { label: "Bot verification", type: "text" },
    },
    async authorize(creds) {
      const db = await getReadyDb();
      const email = String(creds?.email ?? "").trim().toLowerCase();
      const password = String(creds?.password ?? "");
      const preauthToken = String(creds?.preauthToken ?? "");
      let userId: string;
      let mfaAt: Date | null = null;
      if (preauthToken) {
        const verified = verifyPreauthToken(preauthToken);
        if (!verified) return null;
        userId = verified.userId;
        mfaAt = verified.mfaAt;
      } else {
        if (!email || !password) return null;
        const identity = await getRequestIdentity();
        const authenticated = await authenticateCredentials(email, password, {
          ...identity,
          turnstileToken: String(creds?.turnstileToken ?? ""),
        });
        if (!authenticated || authenticated.mfaEnabled) return null;
        userId = authenticated.id;
      }
      const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!user || user.status !== "active") return null;
      const identity = await getRequestIdentity();
      const sid = await createUserSession(user.id, {
        ipHash: identity.ipHash,
        userAgentHash: identity.userAgentHash,
        mfaAt,
      });
      return { id: user.id, name: user.name, email: user.email, sid, sv: user.sessionVersion, mfaAt };
    },
  }),
];

if (googleClientId && googleClientSecret) {
  providers.push(Google({
    clientId: googleClientId,
    clientSecret: googleClientSecret,
    authorization: { params: { scope: "openid email profile" } },
  }));
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  session: { strategy: "jwt", maxAge: 7 * 86_400, updateAge: 86_400 },
  pages: { signIn: "/login", error: "/login" },
  providers,
  callbacks: {
    async signIn({ account, profile }) {
      if (account?.provider !== "google") return true;
      await getReadyDb();
      const identity = getGoogleIdentity(account, profile);
      if (!identity) return "/login?error=google_unverified";

      const linkCookie = (await cookies()).get(GOOGLE_LINK_COOKIE)?.value;
      if (linkCookie) {
        return handleGoogleLink({ identity, rawCookie: linkCookie, accountScope: account.scope });
      }

      const [linked] = await (await getReadyDb())
        .select({ userId: accounts.userId })
        .from(accounts)
        .where(and(
          eq(accounts.provider, "google"),
          eq(accounts.providerAccountId, identity.providerAccountId),
        ))
        .limit(1);

      if (linked) {
        const [user] = await (await getReadyDb()).select().from(users).where(eq(users.id, linked.userId)).limit(1);
        if (!user || user.status !== "active") return "/login?error=google_account_disabled";
        return true;
      }

      const [sameEmail] = await (await getReadyDb())
        .select({ id: users.id })
        .from(users)
        .where(eq(users.emailNormalized, identity.email))
        .limit(1);
      if (sameEmail) return "/login?error=google_account_exists";
      return true;
    },
    async jwt({ token, user, account, profile }) {
      if (account?.provider === "google") {
        await getReadyDb();
        const identity = getGoogleIdentity(account, profile);
        if (!identity) return pendingOnly({
          kind: "conflict",
          email: "",
          providerAccountId: String(account.providerAccountId ?? ""),
          expiresAt: Date.now() + GOOGLE_PENDING_TTL_MS,
          error: "google_unverified",
        });

        const [linked] = await (await getReadyDb())
          .select({ userId: accounts.userId })
          .from(accounts)
          .where(and(
            eq(accounts.provider, "google"),
            eq(accounts.providerAccountId, identity.providerAccountId),
          ))
          .limit(1);

        if (linked) {
          const [user] = await (await getReadyDb()).select().from(users).where(eq(users.id, linked.userId)).limit(1);
          if (!user || user.status !== "active") return pendingOnly({
            kind: "conflict",
            email: identity.email,
            providerAccountId: identity.providerAccountId,
            expiresAt: Date.now() + GOOGLE_PENDING_TTL_MS,
            error: "google_account_disabled",
          });

          if (user.mfaEnabled) {
            const challengeToken = await createLoginChallenge(user.id);
            return pendingOnly({
              kind: "mfa",
              userId: user.id,
              email: identity.email,
              providerAccountId: identity.providerAccountId,
              challengeToken,
              expiresAt: Date.now() + GOOGLE_PENDING_TTL_MS,
            });
          }

          const requestIdentity = await getRequestIdentity();
          const sid = await createUserSession(user.id, {
            ipHash: requestIdentity.ipHash,
            userAgentHash: requestIdentity.userAgentHash,
          });
          await recordSecurityEvent({
            type: "login.success",
            userId: user.id,
            ipHash: requestIdentity.ipHash,
            userAgentHash: requestIdentity.userAgentHash,
            metadata: { method: "google", mfa: false },
          });
          return {
            uid: user.id,
            sid,
            sv: user.sessionVersion,
            mfaAt: undefined,
            name: user.name,
            email: user.email,
            sub: user.id,
          };
        }

        const [sameEmail] = await (await getReadyDb())
          .select({ id: users.id })
          .from(users)
          .where(eq(users.emailNormalized, identity.email))
          .limit(1);
        if (sameEmail) {
          return pendingOnly({
            kind: "conflict",
            email: identity.email,
            providerAccountId: identity.providerAccountId,
            expiresAt: Date.now() + GOOGLE_PENDING_TTL_MS,
            error: "google_account_exists",
          });
        }

        return pendingOnly({
          kind: "signup",
          email: identity.email,
          providerAccountId: identity.providerAccountId,
          expiresAt: Date.now() + GOOGLE_PENDING_TTL_MS,
          name: identity.name,
          scope: account.scope ?? "openid email profile",
        });
      }

      if (user?.id) {
        delete token.pendingOAuth;
        token.uid = user.id;
        token.sid = user.sid;
        token.sv = user.sv;
        token.mfaAt = user.mfaAt?.getTime();
      }
      return token;
    },
    session({ session, token }) {
      if (token.pendingOAuth) {
        return { expires: session.expires } as typeof session;
      }
      if (token.uid) {
        session.user.id = String(token.uid);
        session.user.sid = String(token.sid ?? "");
        session.user.sv = Number(token.sv ?? 0);
        session.user.mfaAt = token.mfaAt ? new Date(Number(token.mfaAt)) : null;
      }
      return session;
    },
    redirect({ url, baseUrl }) {
      if (url.startsWith("/")) return `${baseUrl}${url}`;
      try {
        const target = new URL(url);
        return target.origin === new URL(baseUrl).origin ? target.toString() : baseUrl;
      } catch {
        return baseUrl;
      }
    },
  },
});
