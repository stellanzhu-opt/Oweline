import { describe, expect, it } from "vitest";
import { createRateLimiter } from "@/lib/auth-rate-limit";

describe("createRateLimiter", () => {
  it("blocks the sixth failed attempt inside the window", () => {
    const limiter = createRateLimiter(5, 15 * 60_000);
    const now = new Date("2026-10-22T00:00:00Z");
    for (let i = 0; i < 5; i++) expect(limiter.consume("a@example.com", now).allowed).toBe(true);
    expect(limiter.consume("a@example.com", now)).toMatchObject({ allowed: false, retryAfterSeconds: 900 });
  });

  it("resets after a successful login", () => {
    const limiter = createRateLimiter(2, 60_000);
    const now = new Date("2026-10-22T00:00:00Z");
    limiter.consume("a@example.com", now);
    limiter.consume("a@example.com", now);
    limiter.reset("a@example.com");
    expect(limiter.consume("a@example.com", now).allowed).toBe(true);
  });

  it("expires the window", () => {
    const limiter = createRateLimiter(1, 60_000);
    const now = new Date("2026-10-22T00:00:00Z");
    limiter.consume("a@example.com", now);
    expect(limiter.consume("a@example.com", new Date(now.getTime() + 61_000)).allowed).toBe(true);
  });
});
