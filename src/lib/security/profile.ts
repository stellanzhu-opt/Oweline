/** Display names are optional; validate before trimming so controls cannot hide. */
export function parseDisplayName(input: string): { ok: true; name: string | null } | { ok: false } {
  if (/\p{Cc}/u.test(input)) return { ok: false };
  const name = input.trim();
  if (Array.from(name).length > 80) return { ok: false };
  return { ok: true, name: name || null };
}
export interface ProfileUpdateState {
  error: "invalid_name" | null;
  saved: boolean;
}
