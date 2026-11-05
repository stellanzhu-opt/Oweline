/**
 * Auto-send is a trust decision, not a checkbox. A category becomes eligible
 * only after enough manually approved sends and at least one attributed
 * recovery. The threshold is intentionally conservative and easy to audit.
 */
export const DELEGATION_MIN_SENT = 5;
export const DELEGATION_MIN_RECOVERED = 1;

export function canDelegateCategory(sent: number, recovered: number): boolean {
  return sent >= DELEGATION_MIN_SENT && recovered >= DELEGATION_MIN_RECOVERED;
}
