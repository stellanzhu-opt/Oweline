import { docs } from "@/content/docs";
import { changelog, playbooks } from "@/content/library";
import { solutionSlugs } from "@/content/solutions";

export const publicIndexPaths = [
  "/", "/pricing", "/audit", "/audit/demo", "/docs", "/playbooks", "/changelog",
  "/integrations", "/partners", "/legal", "/privacy", "/terms", "/dpa", "/aup", "/refund",
  ...solutionSlugs.map((slug) => `/${slug}`),
  ...docs.en.flatMap((group) => group.items.map((item) => `/docs/${group.id}/${item.slug}`)),
  ...playbooks.en.map((item) => `/playbooks/${item.slug}`),
  ...changelog.en.map((item) => `/changelog/${item.version}`),
];

const visitPaths = new Set([...publicIndexPaths, "/signup", "/audit/report/demo"]);

export function isPublicVisitPath(path: unknown): path is string {
  return typeof path === "string" && visitPaths.has(path);
}
