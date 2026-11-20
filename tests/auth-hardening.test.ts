import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { OTP } from "otplib";
import { createBillingTestDb, TEST_USER_ID, type BillingTestDb } from "./helpers/billing-db";
import { db } from "@/db";
import { authChallenges, loginChallenges, rateLimitBuckets, userMfa, users } from "@/db/schema";
import { encrypt } from "@/lib/crypto";
import { createEmailChallenge, verifyEmailChallenge } from "@/lib/security/email-otp";
import { createLoginChallenge, verifyLoginChallenge, verifyTotpForUser } from "@/lib/security/mfa";

let testDb: BillingTestDb;
const otp = new OTP({ strategy: "totp" });

beforeAll(async () => { testDb = await createBillingTestDb(); }, 60_000);
afterAll(async () => { await testDb?.cleanup(); });
beforeEach(async () => {
  vi.unstubAllEnvs();
  vi.stubEnv("E2E_DISABLE_RATE_LIMIT", "0");
  await db.delete(users);
  await db.delete(authChallenges);
  await db.delete(rateLimitBuckets);
  await db.insert(users).values({ id: TEST_USER_ID, email: "owner@example.com", emailNormalized: "owner@example.com", emailVerifiedAt: new Date() });
});

describe("email OTP boundaries", () => {
  it("does not consume a challenge through a different authentication purpose", async () => {
    const challenge = await createEmailChallenge({ purpose: "signup", emailNorm: "owner@example.com" });
    expect(await verifyEmailChallenge({ challengeId: challenge.id, code: challenge.code, purpose: "login" })).toMatchObject({ ok: false });
    const [row] = await db.select().from(authChallenges).where(eq(authChallenges.id, challenge.id));
    expect(row.consumedAt).toBeNull();
  });

  it("accepts a code only once when requests overlap", async () => {
    const challenge = await createEmailChallenge({ purpose: "login", emailNorm: "owner@example.com" });
    const results = await Promise.all(Array.from({ length: 8 }, () => verifyEmailChallenge({ challengeId: challenge.id, code: challenge.code, purpose: "login" })));
    expect(results.filter((result) => result.ok)).toHaveLength(1);
  });

  it("counts simultaneous wrong attempts without lost updates", async () => {
    const challenge = await createEmailChallenge({ purpose: "login", emailNorm: "owner@example.com" });
    const wrongCode = challenge.code === "000000" ? "000001" : "000000";
    await Promise.all(Array.from({ length: 8 }, () => verifyEmailChallenge({ challengeId: challenge.id, code: wrongCode, purpose: "login" })));
    const [row] = await db.select().from(authChallenges).where(eq(authChallenges.id, challenge.id));
    expect(row.attempts).toBe(5);
    expect(await verifyEmailChallenge({ challengeId: challenge.id, code: challenge.code, purpose: "login" })).toMatchObject({ ok: false, reason: "too_many_attempts" });
  });
});

describe("MFA consumption and throttling", () => {
  async function enrollment() {
    const secret = otp.generateSecret();
    await db.insert(userMfa).values({ userId: TEST_USER_ID, secretEncrypted: encrypt(secret, `mfa:${TEST_USER_ID}`), enabledAt: new Date() });
    return otp.generateSync({ secret });
  }

  it("atomically consumes a TOTP step rather than only checking it", async () => {
    const code = await enrollment();
    const results = await Promise.all(Array.from({ length: 6 }, () => verifyTotpForUser(TEST_USER_ID, code)));
    expect(results.filter((result) => result.ok)).toHaveLength(1);
  });

  it("limits MFA guesses across independent login challenges and step-up calls", async () => {
    await enrollment();
    for (let index = 0; index < 5; index++) {
      const token = await createLoginChallenge(TEST_USER_ID);
      expect(await verifyLoginChallenge(token, "not-a-code")).toBeNull();
    }
    expect(await verifyTotpForUser(TEST_USER_ID, "not-a-code")).toMatchObject({ ok: false, reason: "rate_limited" });
  });

  it("allows only five claims on a login challenge under contention", async () => {
    await enrollment();
    const token = await createLoginChallenge(TEST_USER_ID);
    await Promise.all(Array.from({ length: 10 }, () => verifyLoginChallenge(token, "not-a-code")));
    const [row] = await db.select().from(loginChallenges);
    expect(row.attempts).toBe(5);
  });
});
