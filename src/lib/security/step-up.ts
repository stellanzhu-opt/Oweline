export function hasRecentStepUp(
  current: { user: { mfaEnabled: boolean }; session: { mfaAt: Date | null } },
  maxAgeMs = 15 * 60_000,
): boolean {
  if (!current.user.mfaEnabled) return true;
  return !!current.session.mfaAt && Date.now() - current.session.mfaAt.getTime() <= maxAgeMs;
}
