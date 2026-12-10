import { sendGmailMessage } from "./gmail-service";
import { sendGraphMessage } from "./graph-service";
import { sendSmtpMessage } from "./smtp-service";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { mailboxConnections } from "@/db/schema";
import {
  liveModeForTransport,
  TransportSendError,
  type ImmutableMail,
  type SendResult,
} from "./transport";
import type { ResolvedSenderIdentity } from "./sending-identity";
import { assertTransportPurpose } from "./provider-policy";
import {
  mailboxValidationOrigin,
  withMailboxValidationOrigin,
} from "./mailbox-readiness";

export function classifyResendFailure(error: {
  name?: string;
  statusCode?: number | null;
}, now = new Date()):
  | { state: "definitely_rejected"; code: string; retryAt?: Date }
  | { state: "unknown"; code: string } {
  const code = error.name ?? "resend_rejected";
  if (code === "monthly_quota_exceeded" || code === "daily_quota_exceeded") {
    return { state: "definitely_rejected", code: "resend_quota_exceeded" };
  }
  if (code === "concurrent_idempotent_requests") {
    return { state: "unknown", code: "resend_result_unknown" };
  }
  if (
    error.statusCode === 429
    || code === "rate_limit_exceeded"
  ) {
    return {
      state: "definitely_rejected",
      code: "resend_rate_limited",
      retryAt: new Date(now.getTime() + 60_000),
    };
  }
  if (
    error.statusCode == null
    || error.statusCode >= 500
    || code === "application_error"
    || code === "internal_server_error"
  ) {
    return { state: "unknown", code: "resend_result_unknown" };
  }
  return { state: "definitely_rejected", code };
}

export async function dispatchTransport(input: {
  mail: ImmutableMail;
  identity: ResolvedSenderIdentity;
  idempotencyKey?: string;
  managedEspApiKey?: string | null;
  beforeDispatch?: () => Promise<void>;
}): Promise<SendResult> {
  const { identity, mail } = input;
  if (mail.providerAccountId !== identity.providerAccountId || mail.transportKind !== identity.transportKind) {
    throw new TransportSendError("definitely_rejected", "transport_identity_mismatch");
  }
  await assertTransportPurpose(mail.purpose, identity);
  await input.beforeDispatch?.();
  const live = liveModeForTransport(identity.transportKind);
  const production = process.env.NODE_ENV === "production";
  if (!live) {
    if (production) {
      throw new TransportSendError(
        "definitely_rejected",
        `${identity.transportKind}_live_mode_required`,
      );
    }
    if (mail.transportConnectionId && ["gmail_api", "graph", "smtp"].includes(identity.transportKind)) {
      const [mailbox] = await db.select({ capabilitiesJson: mailboxConnections.capabilitiesJson })
        .from(mailboxConnections)
        .where(and(
          eq(mailboxConnections.id, mail.transportConnectionId),
          eq(mailboxConnections.orgId, mail.orgId),
        ))
        .limit(1);
      if (mailboxValidationOrigin(mailbox?.capabilitiesJson) !== "live") {
        const checkedAt = new Date();
        await db.update(mailboxConnections).set({
          status: "pending_validation",
          fromValidatedAt: null,
          healthStatus: "mock_validated",
          lastHealthCheckedAt: checkedAt,
          capabilitiesJson: withMailboxValidationOrigin(mailbox?.capabilitiesJson, "mock"),
          updatedAt: checkedAt,
        }).where(and(
          eq(mailboxConnections.id, mail.transportConnectionId),
          eq(mailboxConnections.orgId, mail.orgId),
        ));
      }
    }
    return {
      id: mail.outboxId,
      via: "outbox",
      state: "accepted",
      status: "sent",
      providerMessageId: null,
    };
  }
  if (identity.transportKind === "managed_esp") {
    if (!input.managedEspApiKey) {
      throw new TransportSendError("definitely_rejected", "resend_api_key_missing");
    }
    try {
      const { Resend } = await import("resend");
      const resend = new Resend(input.managedEspApiKey);
      const response = await resend.emails.send({
        from: `"${identity.fromName.replace(/["\r\n]/g, "")}" <${identity.fromEmail}>`,
        to: mail.to,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        replyTo: mail.replyToEmail,
      }, input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : undefined);
      if (response.error) {
        const failure = classifyResendFailure(response.error);
        throw new TransportSendError(
          failure.state,
          failure.code,
          "retryAt" in failure ? failure.retryAt : undefined,
        );
      }
      if (!response.data?.id) throw new TransportSendError("unknown", "resend_result_unknown");
      return {
        id: mail.outboxId,
        via: "resend",
        state: "accepted",
        status: "sent",
        providerMessageId: response.data.id,
      };
    } catch (error) {
      if (error instanceof TransportSendError) throw error;
      throw new TransportSendError("unknown", "resend_result_unknown");
    }
  }

  if (identity.transportKind === "gmail_api") {
    if (!mail.transportConnectionId) {
      throw new TransportSendError("definitely_rejected", "gmail_mailbox_missing");
    }
    const result = await sendGmailMessage({
      orgId: mail.orgId,
      connectionId: mail.transportConnectionId,
      identity,
      to: mail.to,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      allowUnvalidated: mail.allowUnvalidated,
    });
    if (!result.ok) {
      const retryAt = result.state === "definitely_rejected" && "retryAt" in result
        ? result.retryAt
        : undefined;
      throw new TransportSendError(
        result.state,
        result.code,
        retryAt,
      );
    }
    return {
      id: mail.outboxId,
      via: "gmail_api",
      state: "accepted",
      status: "sent",
      providerMessageId: result.providerMessageId,
    };
  }

  if (identity.transportKind === "graph") {
    if (!mail.transportConnectionId) {
      throw new TransportSendError("definitely_rejected", "graph_mailbox_missing");
    }
    const result = await sendGraphMessage({
      orgId: mail.orgId,
      connectionId: mail.transportConnectionId,
      identity,
      to: mail.to,
      subject: mail.subject,
      html: mail.html,
      allowUnvalidated: mail.allowUnvalidated,
    });
    if (!result.ok) {
      throw new TransportSendError(
        result.state,
        result.code ?? "graph_http_error",
        "retryAt" in result ? result.retryAt : undefined,
      );
    }
    return {
      id: mail.outboxId,
      via: "graph",
      state: "accepted",
      status: "sent",
      providerMessageId: result.providerMessageId ?? null,
    };
  }

  if (identity.transportKind === "smtp") {
    if (!mail.transportConnectionId) {
      throw new TransportSendError("definitely_rejected", "smtp_mailbox_missing");
    }
    const result = await sendSmtpMessage({
      orgId: mail.orgId,
      connectionId: mail.transportConnectionId,
      identity,
      to: mail.to,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      allowUnvalidated: mail.allowUnvalidated,
    });
    if (!result.ok) {
      throw new TransportSendError(
        result.state,
        result.code,
        "retryAt" in result ? result.retryAt : undefined,
      );
    }
    return {
      id: mail.outboxId,
      via: "smtp",
      state: "accepted",
      status: "sent",
      providerMessageId: result.providerMessageId,
    };
  }

  throw new TransportSendError("definitely_rejected", "byo_esp_not_activated");
}
