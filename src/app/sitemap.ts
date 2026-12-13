import type { MetadataRoute } from "next";
import { publicIndexPaths } from "@/lib/public-pages";

const base = process.env.NEXT_PUBLIC_APP_URL ?? "https://www.oweline.com";

export default function sitemap(): MetadataRoute.Sitemap {
  return publicIndexPaths.map((path) => ({ url: new URL(path, base).href }));
}
