import { describe, expect, it } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { solutionSlugs } from "@/content/solutions";
import { isPublicVisitPath } from "@/lib/public-pages";

describe("public search routes", () => {
  it("lists only public content paths and omits synthetic modification dates", () => {
    const entries = sitemap();
    const paths = entries.map(({ url }) => new URL(url).pathname);
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths).toEqual(expect.arrayContaining(["/audit/demo", "/changelog/v1.2.0", ...solutionSlugs.map((slug) => `/${slug}`)]));
    expect(paths.some((path) => /^\/docs\/[^/]+\/[^/]+$/.test(path))).toBe(true);
    expect(paths.some((path) => /^\/playbooks\/[^/]+$/.test(path))).toBe(true);
    expect(paths.some((path) => /^\/(?:login|signup|dashboard|admin|api|audit\/report)(?:\/|$)/.test(path))).toBe(false);
    expect(entries.every((entry) => entry.lastModified === undefined)).toBe(true);
  });

  it("uses the sitemap origin in robots", () => {
    const home = new URL(sitemap()[0].url);
    expect(robots().sitemap).toBe(new URL("/sitemap.xml", home).href);
  });

  it("accepts public analytics entrypoints without retaining report tokens or private paths", () => {
    expect(isPublicVisitPath("/signup")).toBe(true);
    expect(isPublicVisitPath("/audit/report/demo")).toBe(true);
    expect(isPublicVisitPath("/audit/report/private-token")).toBe(false);
    expect(isPublicVisitPath("/dashboard/receivables/private-case")).toBe(false);
    expect(isPublicVisitPath("/signup?email=person@example.com")).toBe(false);
  });
});
