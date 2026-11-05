import { describe, it, expect } from "vitest";
import { buildFunnel } from "@/lib/admin/funnel";
import { classifyReferrer } from "@/lib/analytics/referrer";

describe("buildFunnel", () => {
  it("returns null rates when previous stage is 0", () => {
    const r = buildFunnel({ totalVisitors: 0, totalSignups: 0, stripeConnectedOrgs: 0, paidUsers: 0 });
    expect(r.stages[0].value).toBe(0);
    expect(r.stages[1].rate).toBeNull();
    expect(r.signupRateOfVisitors).toBeNull();
  });

  it("computes single-user funnel", () => {
    const r = buildFunnel({ totalVisitors: 1, totalSignups: 1, stripeConnectedOrgs: 1, paidUsers: 1 });
    expect(r.stages.map((s) => s.value)).toEqual([1, 1, 1, 1]);
    expect(r.stages[1].rate).toBe(100);
    expect(r.stages[2].rate).toBe(100);
    expect(r.stages[3].rate).toBe(100);
  });

  it("computes multi-stage conversion percentages", () => {
    const r = buildFunnel({ totalVisitors: 300, totalSignups: 30, stripeConnectedOrgs: 9, paidUsers: 3 });
    expect(r.stages[1].rate).toBe(10);
    expect(r.stages[2].rate).toBe(30);
    expect(Math.round((r.stages[3].rate as number) * 10) / 10).toBeCloseTo(33.3, 1);
    expect(r.signupRateOfVisitors).toBe(10);
  });

  it("clamps negative inputs", () => {
    const r = buildFunnel({ totalVisitors: -5, totalSignups: -3, stripeConnectedOrgs: 0, paidUsers: 0 });
    expect(r.stages[0].value).toBe(0);
    expect(r.stages[1].value).toBe(0);
  });
});

describe("classifyReferrer", () => {
  it("treats null as direct", () => {
    expect(classifyReferrer(null)).toEqual({ domain: null, referrerClass: "direct" });
    expect(classifyReferrer("")).toEqual({ domain: null, referrerClass: "direct" });
  });
  it("classifies search engines", () => {
    expect(classifyReferrer("https://www.google.com/search?q=oweline").referrerClass).toBe("search");
    expect(classifyReferrer("https://www.bing.com/").referrerClass).toBe("search");
    expect(classifyReferrer("https://duckduckgo.com/").referrerClass).toBe("search");
  });
  it("classifies social", () => {
    expect(classifyReferrer("https://twitter.com/user").referrerClass).toBe("social");
    expect(classifyReferrer("https://t.co/abc").referrerClass).toBe("social");
    expect(classifyReferrer("https://x.com/abc").referrerClass).toBe("social");
  });
  it("classifies direct site as other", () => {
    expect(classifyReferrer("https://stripe.com/blog").referrerClass).toBe("other");
    expect(classifyReferrer("https://stripe.com/blog").domain).toBe("stripe.com");
  });
  it("handles malformed input", () => {
    expect(classifyReferrer("not-a-url").referrerClass).toBe("other");
  });
});
