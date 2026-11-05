export function normalizeEmail(input: string): string {
  return input.normalize("NFKC").trim().toLowerCase();
}

/**
 * Alias-folded key used ONLY for trial eligibility. Never use it as an identity:
 * two real users can legitimately share a folded key.
 */
export function abuseKeyForEmail(input: string): string {
  const normalized = normalizeEmail(input);
  const at = normalized.lastIndexOf("@");
  if (at <= 0) return normalized;
  const local = normalized.slice(0, at);
  const domain = normalized.slice(at + 1);
  const withoutTag = local.split("+")[0] || local;
  if (domain === "gmail.com" || domain === "googlemail.com") {
    return `${withoutTag.replace(/\./g, "")}@gmail.com`;
  }
  return `${withoutTag}@${domain}`;
}

export function isPlausibleEmail(input: string): boolean {
  const email = normalizeEmail(input);
  return email.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
}

export function normalizeChannelTarget(input: string): string {
  return input.normalize("NFKC").trim();
}

