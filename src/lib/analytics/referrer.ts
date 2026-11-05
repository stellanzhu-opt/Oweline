const SEARCH_HOSTS = new Set(["google.com", "bing.com", "duckduckgo.com", "yahoo.com", "baidu.com", "sogou.com", "so.com"]);
const SOCIAL_HOSTS = new Set([
  "facebook.com", "twitter.com", "x.com", "linkedin.com", "reddit.com",
  "instagram.com", "youtube.com", "tiktok.com", "t.co",
]);

/** Classify a raw referrer URL into direct / search / social / other. */
export function classifyReferrer(rawReferrer: string | null | undefined): {
  domain: string | null;
  referrerClass: "direct" | "search" | "social" | "other";
} {
  if (!rawReferrer) return { domain: null, referrerClass: "direct" };
  try {
    const url = new URL(rawReferrer);
    const host = url.hostname.replace(/^www\./, "").toLowerCase();
    if (!host) return { domain: null, referrerClass: "direct" };
    if (SEARCH_HOSTS.has(host) || [...SEARCH_HOSTS].some((h) => host.endsWith("." + h))) {
      return { domain: host, referrerClass: "search" };
    }
    if (SOCIAL_HOSTS.has(host) || [...SOCIAL_HOSTS].some((h) => host.endsWith("." + h))) {
      return { domain: host, referrerClass: "social" };
    }
    return { domain: host, referrerClass: "other" };
  } catch {
    return { domain: null, referrerClass: "other" };
  }
}
