import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface User {
    sid?: string;
    sv?: number;
    mfaAt?: Date | null;
  }

  interface Session {
    user: {
      id: string;
      sid: string;
      sv: number;
      mfaAt?: Date | null;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    uid?: string;
    sid?: string;
    sv?: number;
    mfaAt?: number;
  }
}
