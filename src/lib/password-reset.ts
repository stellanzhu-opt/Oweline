export const RESET_TOKEN_TTL_MS = 60 * 60_000;

export function isResetTokenUsable(expires: Date | null | undefined, now = new Date()): boolean {
  return !!expires && expires.getTime() > now.getTime();
}
