/** A Connect event must carry an account id that exactly matches its tenant. */
export function stripeAccountMatches(
  eventAccount: string | null | undefined,
  connectionAccount: string | null | undefined,
): boolean {
  return !!eventAccount && !!connectionAccount && eventAccount === connectionAccount;
}

interface ConnectionCandidate {
  id: string;
  status: string;
  stripeAccountId: string | null;
  createdAt: Date | string;
}

export function isUsableActiveConnection(
  connection: Pick<ConnectionCandidate, "status" | "stripeAccountId">,
): boolean {
  return connection.status === "active" && Boolean(connection.stripeAccountId);
}

export function hasActiveConnection(
  connections: Array<Pick<ConnectionCandidate, "status" | "stripeAccountId">>,
): boolean {
  return connections.some(isUsableActiveConnection);
}

export type ConnectionSyncState =
  | "not_connected"
  | "awaiting_sync"
  | "synced_empty"
  | "has_invoices";

export function connectionSyncState(input: {
  hasActiveConnection: boolean;
  lastSyncAt: Date | string | null | undefined;
  invoiceCount: number;
}): ConnectionSyncState {
  if (!input.hasActiveConnection) return "not_connected";
  if (input.invoiceCount > 0) return "has_invoices";
  return input.lastSyncAt ? "synced_empty" : "awaiting_sync";
}

/**
 * Returns the connection that should represent the workspace in single-account
 * views and legacy actions. Disconnected signup placeholders must never mask a
 * live BYO or OAuth connection created later.
 */
export function primaryConnection<T extends ConnectionCandidate>(
  connections: T[],
): T | null {
  if (connections.length === 0) return null;

  const newestFirst = [...connections].sort((a, b) => {
    const timeDelta =
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    return timeDelta !== 0 ? timeDelta : b.id.localeCompare(a.id);
  });

  return newestFirst.find(isUsableActiveConnection) ?? newestFirst[0];
}
