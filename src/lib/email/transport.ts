export type TransportKind =
  | "managed_esp"
  | "gmail_api"
  | "graph"
  | "smtp"
  | "byo_esp";

export type MailPurpose = "customer" | "test" | "system";

export type TransportCapabilities = {
  deliveryEvents: boolean;
  complaintEvents: boolean;
  sentCopy: boolean;
  readReplies: false;
  idempotencyWindowSeconds?: number;
};

export type ImmutableMail = {
  orgId: string;
  outboxId: string;
  deliveryId: string;
  to: string;
  subject: string;
  html: string;
  text?: string;
  fromEmail: string;
  fromName: string;
  replyToEmail: string;
  identityRevision: number;
  credentialVersion: number | null;
  contentHash: string;
  transportKind: TransportKind;
  transportConnectionId: string | null;
  providerAccountId: string;
  purpose: MailPurpose;
  allowUnvalidated?: boolean;
};

export type TransportSendResult =
  | { state: "accepted"; providerMessageId?: string | null }
  | { state: "definitely_rejected"; code: string; retryAt?: Date }
  | { state: "unknown"; code: string };

export type SendResult = {
  id: string;
  via: "outbox" | "resend" | "gmail_api" | "graph" | "smtp" | "byo_esp";
  state: "accepted" | "definitely_rejected" | "unknown" | "in_progress";
  status: "sent" | "skipped" | "in_progress";
  providerMessageId?: string | null;
  /** Present when a send was intentionally blocked by an operational switch. */
  reason?: string;
};

export class TransportSendError extends Error {
  constructor(
    readonly state: "definitely_rejected" | "unknown",
    readonly code: string,
    readonly retryAt?: Date,
  ) {
    super(code);
    this.name = "TransportSendError";
  }
}

export interface TransportAdapter {
  readonly kind: TransportKind;
  readonly provider: string;
  capabilities(): TransportCapabilities;
  validate(input: ImmutableMail): Promise<{ ok: true } | { ok: false; code: string }>;
  send(input: ImmutableMail): Promise<TransportSendResult>;
  disconnect(orgId: string, connectionId: string): Promise<void>;
}

export function capabilitiesForTransport(
  transportKind: TransportKind,
  provider = "",
): TransportCapabilities {
  if (transportKind === "managed_esp") {
    return {
      deliveryEvents: true,
      complaintEvents: true,
      sentCopy: false,
      readReplies: false,
      idempotencyWindowSeconds: 86_400,
    };
  }
  if (transportKind === "gmail_api") {
    return {
      deliveryEvents: false,
      complaintEvents: false,
      sentCopy: true,
      readReplies: false,
    };
  }
  if (transportKind === "graph") {
    return {
      deliveryEvents: false,
      complaintEvents: false,
      sentCopy: true,
      readReplies: false,
    };
  }
  if (transportKind === "byo_esp" && provider === "resend") {
    return {
      deliveryEvents: false,
      complaintEvents: false,
      sentCopy: false,
      readReplies: false,
    };
  }
  return {
    deliveryEvents: false,
    complaintEvents: false,
    sentCopy: false,
    readReplies: false,
  };
}

export function liveModeForTransport(
  transportKind: TransportKind,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (transportKind === "managed_esp") return env.RESEND_MODE === "live";
  if (transportKind === "gmail_api") return env.GMAIL_SEND_MODE === "live";
  if (transportKind === "graph") return env.GRAPH_SEND_MODE === "live";
  if (transportKind === "smtp") return env.SMTP_SEND_MODE === "live";
  return env.BYO_ESP_SEND_MODE === "live";
}
