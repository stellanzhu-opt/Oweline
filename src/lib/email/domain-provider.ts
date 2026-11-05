import { Resend } from "resend";
import type { SendingDomainStatus } from "./sending-identity";

export interface EmailDomainRecord {
  record?: string;
  name?: string;
  value?: string;
  type?: string;
  status?: string;
  ttl?: string;
  priority?: number;
  [key: string]: unknown;
}

export interface EmailDomainResult {
  id: string;
  name: string;
  status: SendingDomainStatus;
  region: string;
  records: EmailDomainRecord[];
}

export interface EmailDomainProvider {
  capabilities(): {
    deliveryEvents: boolean;
    complaintEvents: boolean;
    sentCopy: boolean;
    readReplies: false;
    idempotencyWindowSeconds?: number;
  };
  create(domain: string): Promise<EmailDomainResult>;
  verify(providerDomainId: string): Promise<EmailDomainResult>;
  get(providerDomainId: string): Promise<EmailDomainResult>;
  remove(providerDomainId: string): Promise<void>;
  createSendingKey(providerDomainId: string, domain: string): Promise<{ keyId: string; token: string }>;
  revokeSendingKey(keyId: string): Promise<void>;
}

export function mapResendDomainStatus(status: string): SendingDomainStatus {
  if (
    status === "not_started"
    || status === "pending"
    || status === "partially_verified"
    || status === "verified"
    || status === "failed"
    || status === "partially_failed"
  ) {
    return status;
  }
  return "failed";
}

function normalizeDomainResult(value: {
  id: string;
  name: string;
  status: string;
  region?: string;
  records?: unknown[];
}): EmailDomainResult {
  return {
    id: value.id,
    name: value.name,
    status: mapResendDomainStatus(value.status),
    region: value.region ?? "us-east-1",
    records: (value.records ?? []) as EmailDomainRecord[],
  };
}

function liveProvider(env: NodeJS.ProcessEnv): EmailDomainProvider {
  const client = () => {
    const key = env.RESEND_DOMAIN_API_KEY?.trim();
    if (!key) throw new Error("RESEND_DOMAIN_API_KEY missing");
    return new Resend(key);
  };
  const region = env.RESEND_DOMAIN_REGION?.trim() || "us-east-1";

  return {
    capabilities() {
      return {
        deliveryEvents: true,
        complaintEvents: true,
        sentCopy: false,
        readReplies: false,
        idempotencyWindowSeconds: 86_400,
      };
    },
    async create(domain) {
      const result = await client().domains.create({
        name: domain,
        region: region as "us-east-1" | "eu-west-1" | "sa-east-1" | "ap-northeast-1",
        capabilities: { sending: "enabled", receiving: "disabled" },
        openTracking: false,
        clickTracking: false,
        tls: "opportunistic",
      });
      if (result.error || !result.data) {
        throw new Error(result.error?.message ?? "domain_create_failed");
      }
      return normalizeDomainResult(result.data);
    },
    async verify(providerDomainId) {
      const verified = await client().domains.verify(providerDomainId);
      if (verified.error) throw new Error(verified.error.message);
      return this.get(providerDomainId);
    },
    async get(providerDomainId) {
      const result = await client().domains.get(providerDomainId);
      if (result.error || !result.data) {
        throw new Error(result.error?.message ?? "domain_get_failed");
      }
      return normalizeDomainResult(result.data);
    },
    async remove(providerDomainId) {
      const result = await client().domains.remove(providerDomainId);
      if (result.error) throw new Error(result.error.message);
    },
    async createSendingKey(providerDomainId, domain) {
      const result = await client().apiKeys.create({
        name: `Oweline ${domain}`,
        permission: "sending_access",
        domain_id: providerDomainId,
      });
      if (result.error || !result.data?.token || !result.data.id) {
        throw new Error(result.error?.message ?? "sending_key_create_failed");
      }
      return { keyId: result.data.id, token: result.data.token };
    },
    async revokeSendingKey(keyId) {
      const result = await client().apiKeys.remove(keyId);
      if (result.error) throw new Error(result.error.message);
    },
  };
}

const mockDomains = new Map<string, EmailDomainResult>();

function mockProvider(): EmailDomainProvider {
  return {
    capabilities() {
      return {
        deliveryEvents: true,
        complaintEvents: true,
        sentCopy: false,
        readReplies: false,
        idempotencyWindowSeconds: 86_400,
      };
    },
    async create(domain) {
      const id = `domain_mock_${domain}`;
      const result: EmailDomainResult = {
        id,
        name: domain,
        status: "not_started",
        region: "us-east-1",
        records: [
          { record: "SPF", name: "send", type: "MX", value: "feedback-smtp.us-east-1.amazonses.com", priority: 10, status: "not_started" },
          { record: "SPF", name: "send", type: "TXT", value: "v=spf1 include:amazonses.com ~all", status: "not_started" },
          { record: "DKIM", name: "resend._domainkey", type: "TXT", value: "mock-dkim-value", status: "not_started" },
        ],
      };
      mockDomains.set(id, result);
      return result;
    },
    async verify(providerDomainId) {
      const current = mockDomains.get(providerDomainId);
      if (!current) throw new Error("domain_not_found");
      const verified: EmailDomainResult = {
        ...current,
        status: "verified",
        records: current.records.map((record) => ({ ...record, status: "verified" })),
      };
      mockDomains.set(providerDomainId, verified);
      return verified;
    },
    async get(providerDomainId) {
      const current = mockDomains.get(providerDomainId);
      if (!current) throw new Error("domain_not_found");
      return current;
    },
    async remove(providerDomainId) {
      mockDomains.delete(providerDomainId);
    },
    async createSendingKey(providerDomainId, domain) {
      return {
        keyId: `key_mock_${providerDomainId}`,
        token: `re_mock_${domain}`,
      };
    },
    async revokeSendingKey() {
      return;
    },
  };
}

export function getEmailDomainProvider(
  env: NodeJS.ProcessEnv = process.env,
): EmailDomainProvider {
  return env.NODE_ENV === "production" || env.RESEND_MODE === "live"
    ? liveProvider(env)
    : mockProvider();
}
