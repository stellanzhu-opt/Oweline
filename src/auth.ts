import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { db } from "@/db";
import { users } from "@/db/schema";
import { eq } from "drizzle-orm";

export const DEMO_EMAIL = "demo@charget.app";
export const DEMO_PASSWORD = "demo1234";

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      name: "Demo account",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(creds) {
        if (creds?.email !== DEMO_EMAIL || creds?.password !== DEMO_PASSWORD) return null;
        // Ensure the demo user row exists
        const [user] = await db.select().from(users).where(eq(users.email, DEMO_EMAIL)).limit(1);
        return { id: user?.id ?? "00000000-0000-4000-8000-000000000001", name: user?.name ?? "Demo Founder", email: DEMO_EMAIL };
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user?.id) token.uid = user.id;
      return token;
    },
    session({ session, token }) {
      if (token.uid) (session.user as { id?: string }).id = token.uid as string;
      return session;
    },
  },
});
