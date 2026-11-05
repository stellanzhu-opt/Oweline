import { promises as dns } from "node:dns";
import { isIP } from "node:net";

export type SmtpPresetId =
  | "qq"
  | "163"
  | "tencent_exmail"
  | "aliyun_exmail"
  | "139"
  | "yahoo"
  | "icloud";

export interface SmtpPreset {
  id: SmtpPresetId;
  policyProvider: string;
  label: string;
  host: string;
  port: 465 | 587;
  tlsMode: "implicit_tls" | "starttls";
  enabled: boolean;
  experimental: boolean;
  allowedAddressDomains?: readonly string[];
}

export const SMTP_PRESETS: Record<SmtpPresetId, SmtpPreset> = {
  qq: {
    id: "qq",
    policyProvider: "smtp_qq",
    label: "QQ Mail",
    host: "smtp.qq.com",
    port: 465,
    tlsMode: "implicit_tls",
    enabled: true,
    experimental: false,
    allowedAddressDomains: ["qq.com", "foxmail.com"],
  },
  "163": {
    id: "163",
    policyProvider: "smtp_163",
    label: "163 Mail",
    host: "smtp.163.com",
    port: 465,
    tlsMode: "implicit_tls",
    enabled: true,
    experimental: false,
    allowedAddressDomains: ["163.com"],
  },
  tencent_exmail: {
    id: "tencent_exmail",
    policyProvider: "smtp_tencent_exmail",
    label: "Tencent Exmail",
    host: "smtp.exmail.qq.com",
    port: 465,
    tlsMode: "implicit_tls",
    enabled: true,
    experimental: false,
  },
  aliyun_exmail: {
    id: "aliyun_exmail",
    policyProvider: "smtp_aliyun_exmail",
    label: "Aliyun Exmail",
    host: "smtp.qiye.aliyun.com",
    port: 465,
    tlsMode: "implicit_tls",
    enabled: true,
    experimental: false,
  },
  "139": {
    id: "139",
    policyProvider: "smtp_139",
    label: "139 Mail",
    host: "smtp.139.com",
    port: 465,
    tlsMode: "implicit_tls",
    enabled: false,
    experimental: true,
    allowedAddressDomains: ["139.com"],
  },
  yahoo: {
    id: "yahoo",
    policyProvider: "smtp_yahoo",
    label: "Yahoo Mail",
    host: "smtp.mail.yahoo.com",
    port: 465,
    tlsMode: "implicit_tls",
    enabled: true,
    experimental: true,
    allowedAddressDomains: ["yahoo.com"],
  },
  icloud: {
    id: "icloud",
    policyProvider: "smtp_icloud",
    label: "iCloud Mail",
    host: "smtp.mail.me.com",
    port: 587,
    tlsMode: "starttls",
    enabled: true,
    experimental: true,
    allowedAddressDomains: ["icloud.com", "me.com", "mac.com"],
  },
};

export function getSmtpPreset(raw: string): SmtpPreset | null {
  return SMTP_PRESETS[raw as SmtpPresetId] ?? null;
}

export function smtpAddressMatchesPreset(preset: SmtpPreset, email: string): boolean {
  const domain = email.trim().toLowerCase().split("@").at(-1) ?? "";
  return !preset.allowedAddressDomains || preset.allowedAddressDomains.includes(domain);
}

function ipv4Bytes(address: string): number[] | null {
  const bytes = address.split(".").map(Number);
  return bytes.length === 4 && bytes.every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255)
    ? bytes
    : null;
}

export function isPrivateOrUnsafeAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    const bytes = ipv4Bytes(address);
    if (!bytes) return true;
    const [a, b] = bytes;
    return (
      a === 0
      || a === 10
      || a === 127
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168)
      || (a === 100 && b >= 64 && b <= 127)
      || a >= 224
    );
  }
  if (version === 6) {
    const normalized = address.toLowerCase();
    if (
      normalized === "::"
      || normalized === "::1"
      || normalized.startsWith("fc")
      || normalized.startsWith("fd")
      || normalized.startsWith("fe8")
      || normalized.startsWith("fe9")
      || normalized.startsWith("fea")
      || normalized.startsWith("feb")
      || normalized.startsWith("ff")
    ) return true;
    const mapped = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return mapped ? isPrivateOrUnsafeAddress(mapped[1]) : false;
  }
  return true;
}

export async function resolvePublicSmtpAddresses(host: string): Promise<string[]> {
  const [v4, v6] = await Promise.all([
    dns.resolve4(host).catch(() => [] as string[]),
    dns.resolve6(host).catch(() => [] as string[]),
  ]);
  const addresses = Array.from(new Set([...v4, ...v6]));
  if (addresses.length === 0 || addresses.some((address) => isPrivateOrUnsafeAddress(address))) {
    throw new Error("smtp_unsafe_address");
  }
  return addresses;
}

export type SmtpFailureClassification =
  | { state: "definitely_rejected"; code: string; retryAt?: Date }
  | { state: "unknown"; code: string };

export function classifySmtpFailure(error: unknown, now = new Date()): SmtpFailureClassification {
  const value = error as {
    code?: string;
    responseCode?: number;
    response?: string;
    command?: string;
  };
  const code = value.code ?? "";
  const responseCode = value.responseCode ?? 0;
  if (/ETIMEDOUT|ECONNRESET|EPIPE|ESOCKET|EAI_AGAIN/.test(code)) {
    return { state: "unknown", code: "smtp_result_unknown" };
  }
  if (/CERT|TLS|SSL|SELF_SIGNED|HOSTNAME_MISMATCH/.test(code)) {
    return { state: "definitely_rejected", code: "smtp_tls_failed" };
  }
  if (/EAUTH|AUTH|LOGIN|CREDENTIALS/i.test(code) || responseCode === 535) {
    return { state: "definitely_rejected", code: "smtp_auth_failed" };
  }
  if (responseCode === 421 || responseCode === 450 || responseCode === 451 || responseCode === 452) {
    return {
      state: "definitely_rejected",
      code: "smtp_temporary_rejected",
      retryAt: new Date(now.getTime() + 15 * 60_000),
    };
  }
  if (responseCode === 550 || responseCode === 551 || responseCode === 553) {
    return { state: "definitely_rejected", code: "smtp_recipient_rejected" };
  }
  if (responseCode >= 500 && responseCode < 600) {
    return { state: "definitely_rejected", code: "smtp_rejected" };
  }
  return { state: "unknown", code: "smtp_result_unknown" };
}
