import type { MetadataRoute } from "next";

const BASE = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  const routes: { url: string; lastModified: Date; priority: number; changeFrequency: "daily" | "weekly" | "monthly" }[] = [
    { url: `${BASE}`, lastModified: now, priority: 1, changeFrequency: "weekly" },
    { url: `${BASE}/pricing`, lastModified: now, priority: 0.9, changeFrequency: "weekly" },
    { url: `${BASE}/audit`, lastModified: now, priority: 0.9, changeFrequency: "daily" },
    { url: `${BASE}/docs`, lastModified: now, priority: 0.8, changeFrequency: "weekly" },
    { url: `${BASE}/playbooks`, lastModified: now, priority: 0.8, changeFrequency: "weekly" },
    { url: `${BASE}/changelog`, lastModified: now, priority: 0.6, changeFrequency: "daily" },
    { url: `${BASE}/integrations`, lastModified: now, priority: 0.7, changeFrequency: "weekly" },
    { url: `${BASE}/partners`, lastModified: now, priority: 0.6, changeFrequency: "monthly" },
    { url: `${BASE}/privacy`, lastModified: now, priority: 0.3, changeFrequency: "monthly" },
    { url: `${BASE}/terms`, lastModified: now, priority: 0.3, changeFrequency: "monthly" },
    { url: `${BASE}/dpa`, lastModified: now, priority: 0.3, changeFrequency: "monthly" },
  ];
  return routes;
}
