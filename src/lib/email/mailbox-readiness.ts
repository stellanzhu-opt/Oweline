export type MailboxValidationOrigin = "live" | "mock";

export type MailboxReadinessInput = {
  status: string | null | undefined;
  fromValidatedAt: Date | string | null | undefined;
  healthStatus: string | null | undefined;
  lastHealthCheckedAt: Date | string | null | undefined;
  capabilitiesJson: Record<string, unknown> | null | undefined;
};

export function mailboxValidationOrigin(
  capabilities: Record<string, unknown> | null | undefined,
): MailboxValidationOrigin | null {
  const value = capabilities?.validationOrigin;
  return value === "live" || value === "mock" ? value : null;
}

export function withMailboxValidationOrigin(
  capabilities: Record<string, unknown> | null | undefined,
  origin: MailboxValidationOrigin,
): Record<string, unknown> {
  return { ...(capabilities ?? {}), validationOrigin: origin };
}

export function isMailboxReadyForCustomer(
  input: MailboxReadinessInput,
  credentialVersion: number | null | undefined,
  now = new Date(),
): boolean {
  if (!credentialVersion || credentialVersion < 1) return false;
  if (input.status !== "active" || !input.fromValidatedAt) return false;
  if (mailboxValidationOrigin(input.capabilitiesJson) !== "live") return false;
  if (input.healthStatus !== "fresh" || !input.lastHealthCheckedAt) return false;

  const checkedAt = new Date(input.lastHealthCheckedAt).getTime();
  return Number.isFinite(checkedAt) && now.getTime() - checkedAt <= 24 * 60 * 60_000;
}

export function isMailboxTestable(
  input: Pick<MailboxReadinessInput, "status" | "healthStatus">,
  credentialVersion: number | null | undefined,
): boolean {
  if (!credentialVersion || credentialVersion < 1) return false;
  return (
    ["pending_validation", "active"].includes(input.status ?? "")
    && !["disconnected", "revoked", "auth_failed", "tls_failed"].includes(input.healthStatus ?? "")
  );
}
