import { and, desc, eq, isNull } from "drizzle-orm";
import { getReadyDb, db } from "@/db";
import {
  emailReplyAddresses,
  emailDomainOwnershipChallenges,
  emailSenderDomains,
  mailboxConnections,
  mailboxCredentials,
  mailboxSmtpCredentials,
  orgEmailTransportEntitlements,
  stripeConnectionSenderOverrides,
} from "@/db/schema";
import {
  addSendingDomainAction,
  connectSmtpMailboxAction,
  deleteReplyAddressAction,
  deleteSendingDomainAction,
  disconnectMailboxAction,
  refreshSendingDomainAction,
  pauseSendingIdentityAction,
  resumeSendingAction,
  saveConnectionSenderOverrideAction,
  sendTestEmailAction,
  setDefaultMailboxAction,
  setMailboxFromNameAction,
  setDefaultReplyAddressAction,
  setDefaultSendingDomainAction,
  setSenderModeAction,
  startReplyVerificationAction,
  testMailboxConnectionAction,
  verifyReplyAddressAction,
  verifySendingDomainAction,
} from "@/app/actions";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from "@/components/ui";
import { CopyButton } from "@/components/copy-button";
import { SubmitButton } from "@/components/submit-button";
import { getLang } from "@/i18n";
import { getSessionOrg } from "@/lib/org";
import { getOrgTier } from "@/lib/plans/plan";
import { isUsableActiveConnection } from "@/lib/stripe/account";
import { isSenderDomainReady, resolveSenderIdentity } from "@/lib/email/sending-identity";
import {
  isMailboxReadyForCustomer,
  isMailboxTestable,
  mailboxValidationOrigin,
} from "@/lib/email/mailbox-readiness";
import { mailboxProviderApproval, merchantMailApproval, policyReviewFresh, providerAllowsReceivables, supportsReceivablesPurpose } from "@/lib/email/provider-policy";
import { isGmailSendConfigured } from "@/lib/email/gmail-service";
import { isGraphSendConfigured } from "@/lib/email/graph-service";
import { SMTP_PRESETS } from "@/lib/email/smtp";
import { SettingsTabs } from "../settings-tabs";
import { UpgradeGate } from "@/components/upgrade-gate";

export const dynamic = "force-dynamic";

const ERROR_COPY: Record<string, { en: string; zh: string }> = {
  domain_invalid: { en: "Enter a valid DNS domain, not a URL or email address.", zh: "请输入有效的 DNS 域名，不要填写网址或邮箱地址。" },
  domain_limit: { en: "Your plan has reached its custom-domain limit.", zh: "当前套餐的自定义域名数量已达上限。" },
  domain_duplicate: { en: "That domain is already connected or belongs to another workspace.", zh: "该域名已连接，或已属于其他工作区。" },
  domain_overlap: { en: "The domain overlaps a parent or child domain owned by another workspace.", zh: "该域名与另一个工作区拥有的父域或子域重叠。" },
  domain_claimed: { en: "That domain is already claimed by another workspace.", zh: "该域名已被其他工作区占用。" },
  domain_reservation_expired: { en: "The domain reservation or ownership challenge expired. Add the domain again.", zh: "域名预留或所有权挑战已过期，请重新添加。" },
  policy_blocked: { en: "The mail provider policy review is pending or expired. Customer sending is blocked.", zh: "邮件服务商政策审核尚未通过或已过期，客户邮件发送已被阻止。" },
  platform_sender_missing: { en: "The platform From address is missing or invalid. Customer sending is blocked until the deployment is configured.", zh: "平台发件地址缺失或无效；配置完成前客户邮件发送保持关闭。" },
  domain_provider_unavailable: { en: "The mail provider could not complete this request. Try again later.", zh: "邮件服务商暂时无法完成请求，请稍后重试。" },
  domain_verified_required: { en: "Verify the domain before selecting it for sending.", zh: "请先完成域名验证，再将其设为发件域名。" },
  domain_delete_referenced: { en: "Remove the Stripe sender override that uses this address first.", zh: "请先移除使用该地址的 Stripe 发件覆盖配置。" },
  domain_replace_default: { en: "Select another default sender before removing this one.", zh: "请先选择其他默认发件身份，再删除当前项。" },
  reply_invalid: { en: "Enter a valid Reply-To email address.", zh: "请输入有效的回复邮箱地址。" },
  reply_limit: { en: "Your plan has reached its verified Reply-To limit.", zh: "当前套餐的已验证回复邮箱数量已达上限。" },
  reply_owner_only: { en: "Starter can only use the verified owner login email as Reply-To.", zh: "Starter 只能使用已验证的所有者登录邮箱作为回复邮箱。" },
  reply_duplicate: { en: "This Reply-To email is already verified.", zh: "该回复邮箱已经验证。" },
  reply_cooldown: { en: "Wait 60 seconds before requesting another code.", zh: "请等待 60 秒后再获取新的验证码。" },
  reply_rate_limited: { en: "Too many verification attempts. Try again later.", zh: "验证请求过于频繁，请稍后重试。" },
  reply_mail_budget: { en: "The authentication mail budget is temporarily exhausted.", zh: "认证邮件当日预算暂时耗尽。" },
  reply_mail_failed: { en: "The verification email could not be sent.", zh: "验证邮件发送失败。" },
  reply_code_invalid: { en: "The code is invalid, expired, or has reached its attempt limit.", zh: "验证码无效、已过期，或已达到尝试上限。" },
  reply_default_required: { en: "Select another default Reply-To before removing this one.", zh: "请先选择其他默认回复邮箱，再删除当前项。" },
  reply_verified_required: { en: "Verify the Reply-To address before using it.", zh: "请先验证回复邮箱再使用。" },
  connection_not_found: { en: "The selected Stripe connection is not available.", zh: "所选 Stripe 连接不存在或不属于当前工作区。" },
  connection_not_eligible: { en: "This Stripe connection is outside your current plan allowance. Upgrade or choose an included connection.", zh: "该 Stripe 连接超出当前套餐允许范围，请升级套餐或选择套餐内的连接。" },
  sender_not_allowed: { en: "Custom sending is available on Growth, Scale and active trials.", zh: "自定义发件身份对 Growth、Scale 和有效试用期开放。" },
  from_invalid: { en: "The From local-part is invalid.", zh: "发件地址的 local-part 无效。" },
  test_email_failed: { en: "The test message was not accepted by the provider.", zh: "邮件服务商未接受测试邮件。" },
  test_email_unknown: { en: "The provider result is unknown. Check the Outbox before retrying; do not assume the test was accepted.", zh: "邮件服务商结果未知。重试前请先检查发件箱，不要假定测试邮件已被接受。" },
  test_email_rate_limited: { en: "Wait before sending another test message.", zh: "请稍后再发送测试邮件。" },
  gmail_not_configured: { en: "Gmail sending is not configured on this deployment.", zh: "当前部署尚未配置 Gmail 发送。" },
  gmail_disabled: { en: "Gmail sending is disabled until OAuth verification is complete.", zh: "Google OAuth 审核完成前，Gmail 发送保持关闭。" },
  gmail_policy_blocked: { en: "Google mailbox provider policy is not approved.", zh: "Google mailbox 供应商政策尚未批准。" },
  gmail_email_mismatch: { en: "Connect the Google account whose primary email matches your Oweline login email.", zh: "请连接主邮箱与 Oweline 登录邮箱一致的 Google 账号。" },
  gmail_email_unverified: { en: "Google did not report a verified email address.", zh: "Google 未返回已验证邮箱。" },
  gmail_already_linked: { en: "This Google mailbox is linked to another workspace.", zh: "该 Google 邮箱已绑定其他工作区。" },
  gmail_connection_limit: { en: "Your plan has reached its mailbox connection limit.", zh: "当前套餐的邮箱连接数量已达上限。" },
  gmail_oauth_failed: { en: "Google authorization could not be completed.", zh: "Google 授权未完成。" },
  gmail_state_invalid: { en: "The Google authorization request expired or was already used.", zh: "Google 授权请求已过期或已被使用。" },
  gmail_not_found: { en: "The Gmail connection no longer exists.", zh: "Gmail 连接不存在。" },
  gmail_reauth_required: { en: "Gmail authorization expired. Reconnect the mailbox.", zh: "Gmail 授权已失效，请重新连接邮箱。" },
  gmail_reply_to_not_ready: { en: "Verify a Reply-To address before testing Gmail.", zh: "请先验证回复邮箱，再测试 Gmail。" },
  graph_not_configured: { en: "Microsoft sending is not configured on this deployment.", zh: "当前部署尚未配置 Microsoft 发信。" },
  graph_disabled: { en: "Microsoft sending is disabled pending OAuth approval.", zh: "Microsoft OAuth 审核完成前，发信保持关闭。" },
  graph_policy_blocked: { en: "Microsoft mailbox provider policy is not approved.", zh: "Microsoft 邮箱供应商政策尚未批准。" },
  graph_oauth_failed: { en: "Microsoft authorization could not be completed.", zh: "Microsoft 授权未完成。" },
  graph_state_invalid: { en: "The Microsoft authorization request expired or was used.", zh: "Microsoft 授权请求已过期或已被使用。" },
  graph_email_unverified: { en: "Microsoft did not return a usable primary mailbox address.", zh: "Microsoft 未返回可用的主邮箱地址。" },
  graph_already_linked: { en: "This Microsoft mailbox is linked to another workspace.", zh: "该 Microsoft 邮箱已绑定其他工作区。" },
  graph_connection_limit: { en: "Your plan has reached its mailbox connection limit.", zh: "当前套餐的邮箱连接数量已达上限。" },
  graph_no_org: { en: "No workspace is available for this mailbox connection.", zh: "当前账号没有可绑定邮箱的工作区。" },
  mailbox_not_found: { en: "The mailbox connection no longer exists.", zh: "邮箱连接不存在。" },
  smtp_disabled: { en: "SMTP sending is not enabled on this deployment.", zh: "当前部署尚未启用 SMTP 发信。" },
  smtp_invalid_preset: { en: "Choose a supported SMTP provider preset.", zh: "请选择受支持的 SMTP 供应商预设。" },
  smtp_preset_disabled: { en: "This SMTP provider preset is not available yet.", zh: "该 SMTP 供应商预设暂不可用。" },
  smtp_invalid_email: { en: "Enter a valid mailbox address.", zh: "请输入有效的邮箱地址。" },
  smtp_address_mismatch: { en: "The mailbox address does not match the selected provider.", zh: "邮箱地址与所选供应商不匹配。" },
  smtp_plan_required: { en: "SMTP sending is available on Growth, Scale and active trials with pilot access.", zh: "SMTP 发信对具有试点资格的 Growth、Scale 和有效试用期开放。" },
  smtp_invite_required: { en: "SMTP access is invite-only for this workspace.", zh: "当前工作区尚未获得 SMTP 试点资格。" },
  smtp_policy_blocked: { en: "The SMTP provider policy is not approved.", zh: "SMTP 供应商政策尚未批准。" },
  smtp_connection_limit: { en: "The mailbox connection limit has been reached.", zh: "邮箱连接数量已达上限。" },
  smtp_tls_failed: { en: "TLS certificate validation failed.", zh: "TLS 证书校验失败。" },
  smtp_auth_failed: { en: "SMTP authentication failed. Check the auth code.", zh: "SMTP 认证失败，请检查授权码。" },
  smtp_connection_failed: { en: "SMTP connection or DNS validation failed.", zh: "SMTP 连接或 DNS 安全校验失败。" },
};

function StatusBadge({ status, lang = "en" }: { status: string; lang?: "en" | "zh" }) {
  const variant = status === "verified" ? "success" : status === "failed" || status === "partially_failed" ? "warning" : "muted";
  const labels: Record<string, { en: string; zh: string }> = {
    active: { en: "Active", zh: "已启用" },
    pending_validation: { en: "Test required", zh: "需要测试" },
    reauth_required: { en: "Reconnect required", zh: "需要重新授权" },
    provider_blocked: { en: "Provider blocked", zh: "供应商拒绝" },
    user_disconnected: { en: "Disconnected", zh: "已断开" },
    verified: { en: "Verified", zh: "已验证" },
    pending: { en: "Pending", zh: "待处理" },
    failed: { en: "Failed", zh: "失败" },
    partially_failed: { en: "Partially failed", zh: "部分失败" },
  };
  const label = labels[status]?.[lang] ?? status.replaceAll("_", " ");
  return <Badge variant={variant}>{label}</Badge>;
}

export default async function EmailSettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await getReadyDb();
  const sp = await searchParams;
  const lang = await getLang();
  const session = await getSessionOrg();
  if (!session) return null;
  const { org, conns } = session;
  const tier = (await getOrgTier(org.id)).tier;
  const domains = await db.select().from(emailSenderDomains)
    .where(and(eq(emailSenderDomains.orgId, org.id), isNull(emailSenderDomains.releasedAt)))
    .orderBy(desc(emailSenderDomains.createdAt));
  const replies = await db.select().from(emailReplyAddresses)
    .where(eq(emailReplyAddresses.orgId, org.id))
    .orderBy(desc(emailReplyAddresses.createdAt));
  const verifiedReplyCount = replies.filter((reply) => reply.status === "verified").length;
  const overrides = await db.select().from(stripeConnectionSenderOverrides)
    .where(eq(stripeConnectionSenderOverrides.orgId, org.id));
  const mailboxes = await db.select().from(mailboxConnections)
    .where(eq(mailboxConnections.orgId, org.id))
    .orderBy(desc(mailboxConnections.createdAt));
  const [oauthMailboxCredentials, smtpMailboxCredentials] = await Promise.all([
    db.select({
      connectionId: mailboxCredentials.connectionId,
      credentialVersion: mailboxCredentials.credentialVersion,
    }).from(mailboxCredentials)
      .innerJoin(mailboxConnections, eq(mailboxCredentials.connectionId, mailboxConnections.id))
      .where(eq(mailboxConnections.orgId, org.id)),
    db.select({
      connectionId: mailboxSmtpCredentials.connectionId,
      credentialVersion: mailboxSmtpCredentials.credentialVersion,
    }).from(mailboxSmtpCredentials)
      .innerJoin(mailboxConnections, eq(mailboxSmtpCredentials.connectionId, mailboxConnections.id))
      .where(eq(mailboxConnections.orgId, org.id)),
  ]);
  const mailboxCredentialVersions = new Map([
    ...oauthMailboxCredentials,
    ...smtpMailboxCredentials,
  ].map((row) => [row.connectionId, row.credentialVersion]));
  const mailboxDetails = mailboxes.map((mailbox) => {
    const credentialVersion = mailboxCredentialVersions.get(mailbox.id) ?? null;
    return {
      mailbox,
      credentialVersion,
      validationOrigin: mailboxValidationOrigin(mailbox.capabilitiesJson),
      ready: isMailboxReadyForCustomer(mailbox, credentialVersion),
      testable: isMailboxTestable(mailbox, credentialVersion),
    };
  });
  const transportEntitlements = await db.select().from(orgEmailTransportEntitlements)
    .where(eq(orgEmailTransportEntitlements.orgId, org.id));
  const ownershipChallenges = await db.select().from(emailDomainOwnershipChallenges)
    .where(eq(emailDomainOwnershipChallenges.orgId, org.id))
    .orderBy(desc(emailDomainOwnershipChallenges.createdAt));
  const activeConnections = conns.filter(isUsableActiveConnection);
  const resolved = activeConnections.length > 0
    ? await resolveSenderIdentity(org.id, activeConnections[0].id)
    : await resolveSenderIdentity(org.id, null);
  const providerReady = process.env.RESEND_MODE === "live"
    ? Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM)
    : process.env.NODE_ENV !== "production";
  const domainProviderReady = process.env.RESEND_MODE === "live"
    ? Boolean(process.env.RESEND_DOMAIN_API_KEY)
    : process.env.NODE_ENV !== "production";
  const policy = await merchantMailApproval();
  const readyDomains = domains.filter((domain) => (
    isSenderDomainReady({
      ownershipVerifiedAt: domain.ownershipVerifiedAt,
      status: domain.status,
      lastCheckedAt: domain.lastCheckedAt,
      lastHealthCheckedAt: domain.lastHealthCheckedAt,
      healthStatus: domain.healthStatus,
      disabledAt: domain.disabledAt,
      releasedAt: domain.releasedAt,
      policyApproved: policy.ok,
    })
    && Boolean(domain.sendingKeyId)
  ));
  const activeProviderPolicy = resolved.ok && resolved.identity.transportKind !== "managed_esp"
    ? await mailboxProviderApproval(resolved.identity.provider)
    : policy;
  const policyFresh = activeProviderPolicy.account
    ? policyReviewFresh(activeProviderPolicy.account)
    : false;
  const receivablesApproved = resolved.ok && await providerAllowsReceivables(
    resolved.identity.providerAccountId, resolved.identity.provider, resolved.identity.transportKind,
  );
  const receivablesUnavailable = resolved.ok && !supportsReceivablesPurpose(resolved.identity.provider);
  const gmailConfigured = isGmailSendConfigured();
  const gmailPolicy = await mailboxProviderApproval("google");
  const graphConfigured = isGraphSendConfigured();
  const graphPolicy = await mailboxProviderApproval("microsoft");
  const smtpEnabled = process.env.SMTP_SEND_ENABLED === "true";
  const entitledSmtpProviders = new Set(
    transportEntitlements
      .filter((row) => (
        row.transportKind === "smtp"
        && row.status === "active"
        && (!row.validUntil || row.validUntil.getTime() > Date.now())
      ))
      .map((row) => row.provider),
  );
  const smtpEntitled = entitledSmtpProviders.size > 0;
  const smtpPolicyRows = await Promise.all(
    Object.values(SMTP_PRESETS)
      .filter((preset) => preset.enabled && entitledSmtpProviders.has(preset.policyProvider))
      .map(async (preset) => ({
        preset,
        policy: await mailboxProviderApproval(preset.policyProvider),
      })),
  );
  const supportedSmtpPresets = smtpPolicyRows
    .filter((row) => row.policy.ok)
    .map((row) => row.preset);
  const smtpPilotAvailable = smtpEnabled
    && smtpEntitled
    && supportedSmtpPresets.length > 0
    && (tier.id === "growth" || tier.id === "scale" || tier.id === "trial");
  const error = sp.error ? ERROR_COPY[sp.error]?.[lang] : null;
  const replyPending = sp.reply_pending ?? "";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{lang === "zh" ? "邮件与发件身份" : "Email & sending"}</h1>
        <p className="text-sm text-muted-foreground">
          {lang === "zh"
            ? "管理客户收到的 From、回复邮箱、自定义域名与每个 Stripe 账户的发件覆盖。"
            : "Manage the From and Reply-To identities customers see, custom domains, and per-Stripe-account overrides."}
        </p>
      </div>
      <SettingsTabs active="email" />
      <nav aria-label={lang === "zh" ? "本页导航" : "On this page"} className="flex flex-wrap gap-2 text-xs">
        {[
          ["readiness", lang === "zh" ? "就绪状态" : "Readiness"],
          ["connected-mailboxes", lang === "zh" ? "已连接邮箱" : "Mailboxes"],
          ["default-sender", lang === "zh" ? "默认身份" : "Default sender"],
          ["domains", lang === "zh" ? "自定义域名" : "Domains"],
          ["reply-to", lang === "zh" ? "回复邮箱" : "Reply-To"],
          ["stripe-overrides", lang === "zh" ? "Stripe 覆盖" : "Stripe overrides"],
          ["test-delivery", lang === "zh" ? "测试投递" : "Test delivery"],
        ].map(([id, label]) => (
          <a key={id} href={`#${id}`} className="rounded-full border border-border bg-card px-3 py-1.5 text-muted-foreground transition-colors hover:border-primary/30 hover:text-foreground">
            {label}
          </a>
        ))}
      </nav>

      <div className="grid gap-3 rounded-xl border border-border bg-muted/20 p-4 text-sm md:grid-cols-2">
        <div>
          <p className="font-semibold">{lang === "zh" ? "先分清 From 与 Reply-To" : "From versus Reply-To"}</p>
          <p className="mt-1 leading-6 text-muted-foreground">{lang === "zh" ? "From 是客户看到的发件地址，决定邮件由哪个域名或邮箱发出；Reply-To 是客户点击回复后进入的邮箱，不负责发送。" : "From is the address customers see and determines which domain or mailbox sends the message. Reply-To is where replies arrive; it does not send mail."}</p>
        </div>
        <div>
          <p className="font-semibold">{lang === "zh" ? "选择配置路径" : "Choose a setup path"}</p>
          <p className="mt-1 leading-6 text-muted-foreground">{lang === "zh" ? "想使用 billing@你的域名：配置自定义域名；想使用 Gmail/Outlook 主邮箱：连接邮箱；SMTP 仅限获邀的 Growth/Scale；BYO-ESP 仅限签署合同的 Scale。" : "Use a custom domain for billing@your-domain; connect Gmail/Outlook for the primary mailbox; SMTP is invite-only for Growth/Scale; BYO-ESP is contract-only for Scale."}</p>
        </div>
      </div>

      {error && <div role="alert" className="rounded-lg border border-warning/30 bg-warning/10 p-4 text-sm text-warning">{error}</div>}
      {sp.sender_saved && <div className="rounded-lg border border-success/25 bg-success/10 p-4 text-sm text-success">{lang === "zh" ? "默认发件身份已更新。" : "Default sender updated."}</div>}
      {sp.domain_added && <div className="rounded-lg border border-success/25 bg-success/10 p-4 text-sm text-success">{lang === "zh" ? "域名已添加。请按要求配置 DNS 记录。" : "Domain added. Add the displayed DNS records next."}</div>}
      {sp.domain_checked && <div className="rounded-lg border border-success/25 bg-success/10 p-4 text-sm text-success">{lang === "zh" ? "域名状态已刷新。" : "Domain status refreshed."}</div>}
      {sp.domain_removed && <div className="rounded-lg border border-success/25 bg-success/10 p-4 text-sm text-success">{lang === "zh" ? "域名已安全停用并从可发送列表移除。" : "Domain safely disabled and removed from the sending list."}</div>}
      {sp.reply_verified && <div className="rounded-lg border border-success/25 bg-success/10 p-4 text-sm text-success">{lang === "zh" ? "回复邮箱已验证。" : "Reply-To address verified."}</div>}
      {sp.reply_saved && <div className="rounded-lg border border-success/25 bg-success/10 p-4 text-sm text-success">{lang === "zh" ? "默认回复邮箱已更新。" : "Default Reply-To updated."}</div>}
      {sp.reply_removed && <div className="rounded-lg border border-success/25 bg-success/10 p-4 text-sm text-success">{lang === "zh" ? "回复邮箱已删除。" : "Reply-To address removed."}</div>}
      {sp.connection_sender_saved && <div className="rounded-lg border border-success/25 bg-success/10 p-4 text-sm text-success">{lang === "zh" ? "Stripe 账户发件覆盖已保存；自动发送授权已暂停，请重新确认。" : "Stripe sender override saved; automatic-sending authorization was suspended for review."}</div>}
      {sp.test_sent === "provider" && <div className="rounded-lg border border-success/25 bg-success/10 p-4 text-sm text-success">{lang === "zh" ? "测试邮件已被邮件服务商接受，并已写入发件箱；这不代表最终送达。" : "The provider accepted the test message and it is recorded in the Outbox; this does not prove final delivery."}</div>}
      {sp.test_sent === "mock" && <div className="rounded-lg border border-warning/25 bg-warning/10 p-4 text-sm text-warning">{lang === "zh" ? "本地 mock 模式已记录测试邮件到发件箱，未调用真实邮件服务商。" : "Local mock mode recorded the test in the Outbox without calling a real provider."}</div>}
      {sp.sender_paused && <div className="rounded-lg border border-warning/25 bg-warning/10 p-4 text-sm text-warning">{lang === "zh" ? "自定义发件身份已暂停，所有新客户邮件保持停发。" : "Custom sending identities are paused; all new customer mail is stopped."}</div>}
      {(sp.mailbox === "connected" || sp.gmail === "connected") && <div className="rounded-lg border border-success/25 bg-success/10 p-4 text-sm text-success">{lang === "zh" ? "邮箱已连接。发送测试成功后才可用于客户邮件。" : "Mailbox connected. A successful test is required before customer mail can use it."}</div>}
      {(sp.mailbox_tested === "provider" || sp.gmail_tested) && <div className="rounded-lg border border-success/25 bg-success/10 p-4 text-sm text-success">{lang === "zh" ? "测试邮件已被邮件服务商接受；这不代表最终送达。" : "The provider accepted the test message; this does not confirm final delivery."}</div>}
      {sp.mailbox_tested === "mock" && <div className="rounded-lg border border-warning/25 bg-warning/10 p-4 text-sm text-warning">{lang === "zh" ? "本地 mock 模式已记录测试，不会调用真实邮箱或 SMTP 服务商。" : "Local mock mode recorded the test without calling a real mailbox or SMTP provider."}</div>}
      {sp.gmail_default && <div className="rounded-lg border border-success/25 bg-success/10 p-4 text-sm text-success">{lang === "zh" ? "邮箱已设为组织默认发件身份。" : "The mailbox is now the default organization sender."}</div>}
      {sp.mailbox_saved && <div className="rounded-lg border border-success/25 bg-success/10 p-4 text-sm text-success">{lang === "zh" ? "邮箱显示名已更新；自动发送授权已暂停，请重新确认。" : "Mailbox display name updated; automatic-sending authorization was suspended for review."}</div>}
      {(sp.mailbox_disconnected || sp.gmail_disconnected) && <div className="rounded-lg border border-success/25 bg-success/10 p-4 text-sm text-success">{lang === "zh" ? "邮箱已断开，本地凭据已删除。" : "Mailbox disconnected and local credentials deleted."}</div>}
      {sp.smtp_connected && <div className="rounded-lg border border-success/25 bg-success/10 p-4 text-sm text-success">{lang === "zh" ? "SMTP 连接已保存。请发送测试邮件；测试被接受后该邮箱才会启用。" : "SMTP connection saved. Send a test; the mailbox is enabled only after the test is accepted."}</div>}
      {!policy.ok && <div role="alert" className="rounded-lg border border-destructive/25 bg-destructive/10 p-4 text-sm text-destructive">{lang === "zh" ? "托管 ESP 的商户邮件政策尚未获批；依赖该托管通道的生产催收发送保持关闭。Gmail、Microsoft 与 SMTP 仍分别受各自政策和连接状态约束。" : "The managed-ESP merchant-mail policy is not approved. Production collection sending through that managed transport is blocked; Gmail, Microsoft and SMTP remain subject to their own policies and connection state."}</div>}

      <Card id="readiness" className="scroll-mt-24">
        <CardHeader>
          <CardTitle>{lang === "zh" ? "发件就绪状态" : "Sending readiness"}</CardTitle>
          <CardDescription>
            {lang === "zh"
              ? "这里只显示配置状态。服务商接受不等于最终送达，最终状态以投递 Webhook 为准。"
              : "This is configuration readiness. Provider acceptance is not final delivery; delivery webhooks update the final state."}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            [lang === "zh" ? "当前发送通道" : "Active transport", resolved.ok ? resolved.identity.transportKind.replaceAll("_", " ") : providerReady ? "Ready" : "Action required"],
            [lang === "zh" ? "发件身份" : "From identity", resolved.ok ? resolved.identity.fromEmail : resolved.reason],
            [lang === "zh" ? "回复邮箱" : "Reply-To", resolved.ok ? resolved.identity.replyToEmail : "Action required"],
            [
              lang === "zh" ? "当前通道通用审核" : "General transport review",
              activeProviderPolicy.ok
                ? (policyFresh ? (lang === "zh" ? "已批准" : "Approved") : (lang === "zh" ? "仅开发环境" : "Development only"))
                : (lang === "zh" ? "已阻止" : "Blocked"),
            ],
            [
              lang === "zh" ? "商业应收提醒许可" : "Receivables approval",
              receivablesApproved
                ? (lang === "zh" ? "用途凭证有效" : "Purpose evidence valid")
                : receivablesUnavailable
                  ? (lang === "zh" ? "此通道不提供客户应收提醒。仍可复制草稿。" : "This channel cannot send receivables reminders. Drafts can still be copied.")
                  : (lang === "zh" ? "缺少有效用途凭证" : "Valid purpose evidence required"),
            ],
            [lang === "zh" ? "套餐资格" : "Plan eligibility", tier.customSendingDomain ? tier.label : "Starter · platform only"],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border border-border bg-muted/30 p-3">
              <p className="text-xs font-medium text-muted-foreground">{label}</p>
              <p className="mt-1 break-all text-sm font-semibold">{value}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      {smtpPilotAvailable && (
        <Card>
          <CardHeader>
            <CardTitle>{lang === "zh" ? "邀请制 SMTP 试点" : "Invite-only SMTP pilot"}</CardTitle>
            <CardDescription>
              {lang === "zh"
                ? "只支持固定供应商预设。不要填写任意 SMTP host、代理或证书设置。"
                : "Only fixed provider presets are supported. Do not enter an arbitrary SMTP host, proxy or certificate setting."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-lg border border-warning/25 bg-warning/10 p-4 text-xs leading-5 text-warning">
              {lang === "zh"
                ? "SMTP 授权码通常不是严格的 send-only 权限，可能同时拥有其他邮箱访问能力。仅在你信任本平台并已开启邮箱服务商 SMTP 服务时使用。"
                : "An SMTP auth code is often not strictly send-only and may grant broader mailbox access. Use it only after enabling SMTP in your provider and trusting this platform."}
            </div>
            <form action={connectSmtpMailboxAction} className="grid gap-3 md:grid-cols-2">
              <div>
                <Label>{lang === "zh" ? "邮箱供应商" : "Mail provider"}</Label>
                <select name="preset" className="mt-1 block w-full rounded-md border border-input bg-card px-3 py-2 text-sm" required>
                  {supportedSmtpPresets.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label}{preset.experimental ? (lang === "zh" ? "（试验）" : " (experimental)") : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label>{lang === "zh" ? "完整邮箱地址" : "Full mailbox address"}</Label>
                <Input name="email" type="email" autoComplete="email" required className="mt-1" />
              </div>
              <div>
                <Label>{lang === "zh" ? "SMTP 授权码 / 应用专用密码" : "SMTP auth code / app password"}</Label>
                <Input name="secret" type="password" autoComplete="new-password" required className="mt-1" />
              </div>
              <div>
                <Label>{lang === "zh" ? "发件显示名" : "From display name"}</Label>
                <Input name="fromName" defaultValue={org.brandName} maxLength={80} className="mt-1" />
              </div>
              <div className="flex items-end">
                <SubmitButton pendingText={lang === "zh" ? "处理中…" : "Processing…"}>{lang === "zh" ? "保存连接" : "Save connection"}</SubmitButton>
              </div>
            </form>
            <div className="grid gap-2 rounded-lg border border-border bg-muted/20 p-3 text-xs leading-5 text-muted-foreground sm:grid-cols-2">
              <p>{lang === "zh" ? "QQ / 163：先在网页版邮箱开启 SMTP 服务，再生成授权码；不要把网页登录密码填入这里。" : "QQ / 163: enable SMTP in the web mailbox, then generate an auth code. Never enter the web login password."}</p>
              <p>{lang === "zh" ? "腾讯企业邮 / 阿里企业邮：管理员可能默认关闭第三方客户端；若无法认证，请先由管理员开启 SMTP 安全登录。" : "Tencent Exmail / Aliyun Exmail: administrators may disable third-party clients. Enable secure SMTP login first if authentication fails."}</p>
              <p>{lang === "zh" ? "Yahoo / iCloud：先开启两步验证，再生成应用专用密码。试验通道只在真实发送测试通过后开放。" : "Yahoo / iCloud: enable two-factor authentication, then create an app-specific password. Experimental channels open only after a real send test."}</p>
              <p>{lang === "zh" ? "From 固定为你验证的邮箱地址；回复地址仍需在下方 Reply-To 区域单独验证。测试邮件只发送到你当前登录邮箱。" : "From is fixed to the mailbox you authenticate. Verify the Reply-To separately below. Test messages go only to your current login email."}</p>
            </div>
          </CardContent>
        </Card>
      )}

      {!smtpPilotAvailable && (
        <Card>
          <CardHeader>
            <CardTitle>{lang === "zh" ? "邀请制 SMTP 试点" : "Invite-only SMTP pilot"}</CardTitle>
            <CardDescription>
              {lang === "zh"
                ? "支持固定供应商预设的 QQ、163、腾讯企业邮、阿里企业邮、Yahoo 与 iCloud。"
                : "Fixed presets for QQ, 163, Tencent Exmail, Aliyun Exmail, Yahoo and iCloud."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {tier.maxMailboxConnections === 0 ? (
              <UpgradeGate
                lang={lang}
                currentPlan={tier.label}
                requiredPlan="Growth"
                featureName={lang === "zh" ? "使用自己的 SMTP 邮箱发信" : "Send through your own SMTP mailbox"}
                description={lang === "zh"
                  ? "Starter 只能使用平台发件身份。Growth、Scale 和 Trial 在获得试点资格后可以使用固定供应商的 SMTP 授权码。"
                  : "Starter uses only the platform sender. Growth, Scale and Trial can use fixed-provider SMTP auth codes after receiving pilot access."}
                highlights={lang === "zh"
                  ? ["固定供应商预设", "TLS 强制校验", "统一发件箱与额度"]
                  : ["Fixed provider presets", "Enforced TLS validation", "Unified outbox and quotas"]}
              />
            ) : (
              <div className="rounded-xl border border-border bg-muted/30 p-4 text-sm text-muted-foreground">
                {lang === "zh"
                  ? "该通道当前为邀请制试点。你的套餐已包含连接名额，但工作区尚未获得供应商试点资格或部署尚未启用。"
                  : "This channel is currently an invite-only pilot. Your plan includes the connection allowance, but this workspace has not received pilot access or the deployment has not enabled it."}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card id="connected-mailboxes" className="scroll-mt-24">
        <CardHeader>
          <CardTitle>{lang === "zh" ? "已连接邮箱" : "Connected mailboxes"}</CardTitle>
          <CardDescription>
            {lang === "zh"
              ? "Gmail、Microsoft 和邀请制 SMTP 邮箱统一在这里管理。发送真实测试且服务商接受后，邮箱才会进入客户邮件候选列表；本地 mock 测试不会授予生产发送资格。"
              : "Manage Gmail, Microsoft and invite-only SMTP mailboxes here. A mailbox becomes eligible for customer mail only after a live provider-accepted test; local mock tests never grant production sending eligibility."}
          </CardDescription>
          <p className="text-xs text-muted-foreground">
            {lang === "zh"
              ? "Gmail、Microsoft 与邀请制 SMTP 共用邮箱名额：Growth 1，Scale 3，Trial 1，Starter 0。"
              : "Gmail, Microsoft and invite-only SMTP share the mailbox allowance: Growth 1, Scale 3, Trial 1, Starter 0."}
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-lg border border-border bg-muted/30 p-4 text-xs leading-5 text-muted-foreground">
            <p className="font-semibold text-foreground">{lang === "zh" ? "权限与凭据说明" : "Permissions and credentials"}</p>
            <p className="mt-1">{lang === "zh" ? "Google 仅申请 gmail.send；Microsoft 仅申请 Mail.Send 与 User.Read。SMTP 使用服务商生成的授权码，不是严格 send-only 权限，可能拥有更广泛的邮箱访问能力；Oweline 不会用它读取邮件。" : "Google requests only gmail.send; Microsoft requests only Mail.Send and User.Read. SMTP uses a provider-generated auth code that is not strictly send-only and may grant broader mailbox access; Oweline does not use it to read mail."}</p>
            <p className="mt-2">{lang === "zh" ? "不包含收件箱读取、Send As 管理、回复解析或最终送达保证。" : "No inbox reading, Send As administration, reply parsing, or final-delivery guarantee."}</p>
            <p className="mt-2">{lang === "zh" ? "Microsoft 工作或学校账号可能要求管理员同意；若组织策略禁止用户授权，连接会被拒绝且不会扩大为全租户权限。" : "Microsoft work or school accounts may require administrator consent. If tenant policy blocks user consent, the connection is denied and is never widened to tenant-wide permission."}</p>
          </div>
          {tier.maxMailboxConnections === 0 ? (
            <UpgradeGate
              lang={lang}
              currentPlan={tier.label}
              requiredPlan="Growth"
              featureName={lang === "zh" ? "Gmail / Microsoft 发信邮箱" : "Gmail / Microsoft sending mailbox"}
              description={lang === "zh"
                ? "连接主邮箱后，客户看到的 From 就是该邮箱。Gmail、Microsoft 和邀请制 SMTP 共用邮箱名额。"
                : "Connect a primary mailbox so customers see that address as From. Gmail, Microsoft and invite-only SMTP share one mailbox allowance."}
              highlights={lang === "zh"
                ? ["Gmail 主邮箱", "Microsoft 主邮箱", "真实测试后启用"]
                : ["Primary Gmail", "Primary Microsoft mailbox", "Enabled only after a live test"]}
            />
          ) : null}
          {tier.maxMailboxConnections > 0 && gmailConfigured && gmailPolicy.ok && (
            <a href="/api/mail/google/start"><Button variant="outline">{lang === "zh" ? "连接 Google 主邮箱" : "Connect Google mailbox"}</Button></a>
          )}
          {tier.maxMailboxConnections > 0 && graphConfigured && graphPolicy.ok && (
            <a href="/api/mail/microsoft/start"><Button variant="outline">{lang === "zh" ? "连接 Microsoft 主邮箱" : "Connect Microsoft mailbox"}</Button></a>
          )}
          <div className="divide-y divide-border rounded-lg border border-border">
            {mailboxDetails.map(({ mailbox, credentialVersion, validationOrigin, ready, testable }) => (
              <div key={mailbox.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="break-all text-sm font-medium">{mailbox.primaryEmail}</p>
                    <Badge variant="muted">{mailbox.transportKind.replaceAll("_", " ")}</Badge>
                    <StatusBadge status={mailbox.status} lang={lang} />
                    {ready ? (
                      <Badge variant="success">{lang === "zh" ? "真实测试通过" : "Live-tested"}</Badge>
                    ) : validationOrigin === "mock" ? (
                      <Badge variant="warning">{lang === "zh" ? "仅本地 mock" : "Local mock only"}</Badge>
                    ) : (
                      <Badge variant="muted">{lang === "zh" ? "需要真实测试" : "Live test required"}</Badge>
                    )}
                    {org.defaultMailboxConnectionId === mailbox.id && <Badge variant="success">{lang === "zh" ? "当前默认" : "Default"}</Badge>}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {lang === "zh" ? "健康状态" : "Health"}: {mailbox.healthStatus}
                    {" · "}{lang === "zh" ? "最后检查" : "Last check"}: {mailbox.lastHealthCheckedAt ? new Date(mailbox.lastHealthCheckedAt).toLocaleString() : "—"}
                    {" · "}{lang === "zh" ? "凭据版本" : "Credential version"}: {credentialVersion ?? "—"}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {lang === "zh" ? "最后刷新" : "Last refresh"}: {mailbox.lastRefreshedAt ? new Date(mailbox.lastRefreshedAt).toLocaleString() : "—"}
                  </p>
                  {mailbox.lastError ? (
                    <p className="mt-1 text-xs text-warning">
                      {lang === "zh"
                        ? "邮箱认证或连接需要处理。请重新授权，或查看使用指南中的故障排查。"
                        : "Mailbox authentication or connection needs attention. Reconnect or follow the troubleshooting section in the guide."}
                    </p>
                  ) : null}
                  <form action={setMailboxFromNameAction} className="mt-2 flex max-w-md items-end gap-2">
                    <input type="hidden" name="connectionId" value={mailbox.id} />
                    <div className="min-w-40 flex-1">
                      <Label className="text-[11px]">{lang === "zh" ? "From 显示名" : "From display name"}</Label>
                      <Input name="fromName" defaultValue={mailbox.fromName ?? org.brandName} maxLength={80} className="mt-1 h-8 text-xs" />
                    </div>
                    <SubmitButton size="sm" variant="ghost" pendingText={lang === "zh" ? "处理中…" : "Processing…"}>{lang === "zh" ? "保存名称" : "Save name"}</SubmitButton>
                  </form>
                </div>
                <div className="flex flex-wrap gap-2">
                  {testable && (
                    <form action={testMailboxConnectionAction}>
                      <input type="hidden" name="connectionId" value={mailbox.id} />
                      <SubmitButton size="sm" variant="outline" pendingText={lang === "zh" ? "处理中…" : "Processing…"}>{lang === "zh" ? "发送真实测试" : "Send live test"}</SubmitButton>
                    </form>
                  )}
                  {ready && org.defaultMailboxConnectionId !== mailbox.id && (
                    <form action={setDefaultMailboxAction}>
                      <input type="hidden" name="connectionId" value={mailbox.id} />
                      <SubmitButton size="sm" pendingText={lang === "zh" ? "处理中…" : "Processing…"}>{lang === "zh" ? "设为默认" : "Make default"}</SubmitButton>
                    </form>
                  )}
                  <form action={disconnectMailboxAction}>
                    <input type="hidden" name="connectionId" value={mailbox.id} />
                    <SubmitButton size="sm" variant="ghost" pendingText={lang === "zh" ? "处理中…" : "Processing…"} confirmMessage={lang === "zh" ? "断开后会立即删除本地保存的凭据并停止使用该邮箱。确定继续吗？" : "Disconnecting deletes the locally stored credential and stops using this mailbox. Continue?"}>{lang === "zh" ? "断开并删除凭据" : "Disconnect & delete credential"}</SubmitButton>
                  </form>
                </div>
              </div>
            ))}
            {mailboxes.length === 0 && <p className="p-4 text-sm text-muted-foreground">{lang === "zh" ? "尚未连接发信邮箱。" : "No sender mailbox is connected."}</p>}
          </div>
          {tier.maxMailboxConnections > 0 && mailboxes.length >= tier.maxMailboxConnections && (
            tier.id === "scale" ? (
              <div className="rounded-xl border border-warning/25 bg-warning/10 p-3 text-xs text-warning">
                {lang === "zh" ? "已达到当前最高套餐的邮箱连接上限。请联系销售调整容量。" : "The highest plan's mailbox connection limit is reached. Contact sales to adjust capacity."}
              </div>
            ) : (
              <UpgradeGate
                lang={lang}
                currentPlan={tier.label}
                requiredPlan={tier.id === "growth" ? "Scale" : "Growth"}
                featureName={lang === "zh" ? "连接更多发信邮箱" : "Connect more sending mailboxes"}
                description={lang === "zh"
                  ? `当前套餐最多保留 ${tier.maxMailboxConnections} 个邮箱连接。已达到上限时仍可查看、测试或断开现有连接。`
                  : `Your plan retains up to ${tier.maxMailboxConnections} mailbox connection(s). Existing connections remain available to review, test or disconnect.`}
                compact
              />
            )
          )}
        </CardContent>
      </Card>

      <Card id="default-sender" className="scroll-mt-24">
        <CardHeader>
          <CardTitle>{lang === "zh" ? "默认发件身份" : "Default sender"}</CardTitle>
          <CardDescription>
            {tier.customSendingDomain
              ? (lang === "zh" ? "默认身份用于未单独覆盖的 Stripe 账户。" : "Used by Stripe accounts without their own override.")
              : (lang === "zh" ? "Starter 只能使用平台统一发件地址；显示名可保留你的品牌。" : "Starter uses Oweline's platform sender; the display name remains your brand.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-lg border border-border bg-muted/30 p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{lang === "zh" ? "邮件头预览" : "Header preview"}</p>
            <p className="mt-2 break-all font-mono text-xs">
              From: {resolved.ok ? `${resolved.identity.fromName} <${resolved.identity.fromEmail}>` : "Not ready"}<br />
              Reply-To: {resolved.ok ? resolved.identity.replyToEmail : "Not ready"}
            </p>
          </div>
          {tier.customSendingDomain ? (
            <div className="flex flex-wrap gap-2">
              <form action={setSenderModeAction}>
                <input type="hidden" name="mode" value="platform" />
                <SubmitButton size="sm" variant={org.senderIdentityMode === "platform" ? "default" : "outline"} pendingText={lang === "zh" ? "处理中…" : "Processing…"}>{lang === "zh" ? "使用平台发件身份" : "Use platform sender"}</SubmitButton>
              </form>
              <form action={setSenderModeAction}>
                <input type="hidden" name="mode" value="custom_domain" />
                <SubmitButton size="sm" variant={org.senderIdentityMode === "custom_domain" ? "default" : "outline"} pendingText={lang === "zh" ? "处理中…" : "Processing…"}>{lang === "zh" ? "使用默认自定义域名" : "Use default custom domain"}</SubmitButton>
              </form>
            </div>
          ) : (
            <UpgradeGate
              lang={lang}
              currentPlan={tier.label}
              requiredPlan="Growth"
              featureName={lang === "zh" ? "自定义发件身份" : "Custom sending identity"}
              description={lang === "zh"
                ? "使用你自己的域名作为客户看到的 From，例如 billing@mail.yourcompany.com。"
                : "Use your own domain as the customer-visible From, for example billing@mail.yourcompany.com."}
              highlights={lang === "zh"
                ? ["自定义 From 域名", "品牌化发件身份", "按 Stripe 账户覆盖"]
                : ["Custom From domain", "Branded sender identity", "Per-Stripe-account overrides"]}
              compact
            />
          )}
        </CardContent>
      </Card>

      <Card id="domains" className="scroll-mt-24">
        <CardHeader>
          <CardTitle>{lang === "zh" ? "自定义发件域名" : "Custom sending domains"}</CardTitle>
          <CardDescription>
            {lang === "zh"
              ? `已使用 ${domains.length} / ${tier.maxSendingDomains}。这里的 DNS 记录是公开配置，不是密码。`
              : `${domains.length} of ${tier.maxSendingDomains} used. DNS records are public configuration, not passwords.`}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="rounded-lg border border-primary/20 bg-primary/5 p-4 text-xs leading-5">
            <p className="font-semibold text-foreground">{lang === "zh" ? "需要填写什么" : "What you provide"}</p>
            <p className="mt-1 text-muted-foreground">
              {lang === "zh"
                ? "自定义域名只需要域名名称与 DNS 服务商中的 SPF/DKIM 记录，不需要邮箱密码、SMTP 授权码或用户 Resend API Key。SMTP 授权码只在单独的邀请制 SMTP 卡片中使用。"
                : "A custom domain needs only the domain name and public SPF/DKIM records. It does not need a mailbox password, SMTP auth code or user Resend API key. SMTP auth codes are used only in the separate invite-only SMTP card."}
            </p>
          </div>

          {!tier.customSendingDomain ? (
            <UpgradeGate
              lang={lang}
              currentPlan={tier.label}
              requiredPlan="Growth"
              featureName={lang === "zh" ? "自定义发件域名" : "Custom sending domain"}
              description={lang === "zh"
                ? "使用自己的域名发送客户邮件。只需要配置公开 DNS 记录，不需要邮箱密码或用户 Resend API Key。"
                : "Send customer email from your own domain. Only public DNS records are required; no mailbox password or user Resend API key."}
              highlights={lang === "zh"
                ? ["自定义 From 地址", "SPF/DKIM 验证", "品牌一致性"]
                : ["Custom From address", "SPF/DKIM verification", "Consistent branding"]}
            />
          ) : (
            <>
              <form action={addSendingDomainAction} className="flex max-w-2xl flex-wrap items-end gap-3">
                <div className="min-w-56 flex-1">
                  <Label htmlFor="sending-domain">{lang === "zh" ? "域名或子域名" : "Domain or subdomain"}</Label>
                  <Input id="sending-domain" name="domain" placeholder="billing.example.com" className="mt-1 font-mono text-xs" required />
                </div>
                <SubmitButton disabled={!domainProviderReady || domains.length >= tier.maxSendingDomains} pendingText={lang === "zh" ? "处理中…" : "Processing…"}>{lang === "zh" ? "添加域名" : "Add domain"}</SubmitButton>
              </form>
              {!domainProviderReady && <p className="text-xs text-warning">{lang === "zh" ? "域名验证服务暂不可用，请联系支持。" : "Domain verification is temporarily unavailable. Contact support."}</p>}

              {domains.map((domain) => (
                <div key={domain.id} className="rounded-xl border border-border p-4">
                  {(() => {
                    const challenge = ownershipChallenges.find((row) => row.domainId === domain.id && !row.consumedAt);
                    const ownershipReady = Boolean(domain.ownershipVerifiedAt);
                    const setDefaultReady = isSenderDomainReady({
                      ownershipVerifiedAt: domain.ownershipVerifiedAt,
                      status: domain.status,
                      lastCheckedAt: domain.lastCheckedAt,
                      lastHealthCheckedAt: domain.lastHealthCheckedAt,
                      healthStatus: domain.healthStatus,
                      disabledAt: domain.disabledAt,
                      releasedAt: domain.releasedAt,
                      policyApproved: policy.ok,
                    }) && Boolean(domain.sendingKeyId);
                    return (
                      <>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-mono text-sm font-semibold">{domain.domain}</p>
                        <StatusBadge status={domain.status} lang={lang} />
                        <Badge variant={ownershipReady ? "success" : "warning"}>{lang === "zh" ? `所有权 ${ownershipReady ? "已验证" : "待验证"}` : `Ownership ${ownershipReady ? "verified" : "pending"}`}</Badge>
                        {domain.isDefault && <Badge variant="success">{lang === "zh" ? "默认" : "Default"}</Badge>}
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">{lang === "zh" ? "最近检查" : "Last checked"}: {domain.lastCheckedAt ? new Date(domain.lastCheckedAt).toLocaleString() : "—"}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <form action={verifySendingDomainAction}>
                        <input type="hidden" name="domainId" value={domain.id} />
                        <SubmitButton size="sm" variant="outline" pendingText={lang === "zh" ? "处理中…" : "Processing…"}>{lang === "zh" ? "重新验证" : "Verify"}</SubmitButton>
                      </form>
                      <form action={refreshSendingDomainAction}>
                        <input type="hidden" name="domainId" value={domain.id} />
                        <SubmitButton size="sm" variant="ghost" pendingText={lang === "zh" ? "处理中…" : "Processing…"}>{lang === "zh" ? "检查状态" : "Check status"}</SubmitButton>
                      </form>
                    </div>
                  </div>

                  <div className="mt-4 space-y-2">
                    {challenge && (
                      <div className="grid gap-2 rounded-lg border border-primary/25 bg-primary/5 p-3 text-xs md:grid-cols-[80px_1fr_auto] md:items-center">
                        <code className="font-semibold">TXT</code>
                        <div className="min-w-0">
                          <p className="break-all font-medium">{challenge.recordName}</p>
                          <p className="mt-1 break-all text-muted-foreground">{challenge.recordValue}</p>
                          <p className="mt-1 text-muted-foreground">{lang === "zh" ? "Oweline 域名所有权挑战" : "Oweline ownership challenge"} · {lang === "zh" ? "过期" : "expires"} {new Date(challenge.expiresAt).toLocaleString()}</p>
                        </div>
                        <CopyButton value={challenge.recordValue} label={lang === "zh" ? "复制值" : "Copy value"} />
                      </div>
                    )}
                    {domain.dnsRecords.map((record, index) => {
                      const value = String(record.value ?? "");
                      return (
                        <div key={`${domain.id}-${index}`} className="grid gap-2 rounded-lg border border-border/70 bg-muted/20 p-3 text-xs md:grid-cols-[80px_1fr_auto] md:items-center">
                          <code className="font-semibold">{String(record.type ?? record.record ?? "TXT")}</code>
                          <div className="min-w-0">
                            <p className="break-all font-medium">{String(record.name ?? "")}</p>
                            <p className="mt-1 break-all text-muted-foreground">
                              {value}
                              {record.priority ? ` · priority ${record.priority}` : ""}
                              {record.ttl ? ` · TTL ${record.ttl}` : ""}
                            </p>
                          </div>
                          <CopyButton value={value} label={lang === "zh" ? "复制值" : "Copy value"} />
                        </div>
                      );
                    })}
                    {domain.dnsRecords.length === 0 && <p className="text-xs text-muted-foreground">{lang === "zh" ? "暂未返回 DNS 记录。" : "No DNS records returned yet."}</p>}
                  </div>
                  <p className="mt-3 text-xs text-muted-foreground">{lang === "zh" ? "DMARC 请沿用你现有的策略；不要为了接入 Oweline 盲目覆盖已有 _dmarc 记录。" : "Keep your existing DMARC policy; do not overwrite an existing _dmarc record just to connect Oweline."}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{lang === "zh" ? "默认域名不能直接删除。请先把其他就绪域名设为默认，并移除引用它的 Stripe 覆盖。" : "The default domain cannot be removed directly. Select another ready default and remove any Stripe overrides that reference it first."}</p>

                  {setDefaultReady && !domain.isDefault && (
                    <form action={setDefaultSendingDomainAction} className="mt-4 grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                      <input type="hidden" name="domainId" value={domain.id} />
                      <div><Label>{lang === "zh" ? "发件显示名" : "From display name"}</Label><Input name="fromName" defaultValue={domain.fromName ?? org.brandName} className="mt-1" /></div>
                      <div><Label>{lang === "zh" ? "地址前缀" : "Local part"}</Label><Input name="localPart" defaultValue={domain.fromLocalPart ?? "billing"} className="mt-1 font-mono text-xs" /></div>
                      <SubmitButton size="sm" pendingText={lang === "zh" ? "处理中…" : "Processing…"}>{lang === "zh" ? "设为默认" : "Set default"}</SubmitButton>
                    </form>
                  )}
                  {!domain.isDefault && (
                    <form action={deleteSendingDomainAction} className="mt-3">
                      <input type="hidden" name="domainId" value={domain.id} />
                      <SubmitButton size="sm" variant="ghost" pendingText={lang === "zh" ? "处理中…" : "Processing…"} confirmMessage={lang === "zh" ? "删除域名会撤销发送配置；如有 Stripe 覆盖仍引用它，操作会被拒绝。确定继续吗？" : "Removing the domain revokes its sending configuration. If a Stripe override still references it, the operation is rejected. Continue?"}>{lang === "zh" ? "删除域名" : "Remove domain"}</SubmitButton>
                    </form>
                  )}
                      </>
                    );
                  })()}
                </div>
              ))}
              {tier.maxSendingDomains > 0 && domains.length >= tier.maxSendingDomains && (
                tier.id === "scale" ? (
                  <div className="rounded-xl border border-warning/25 bg-warning/10 p-3 text-xs text-warning">
                    {lang === "zh" ? "已达到当前最高套餐的自定义域名上限。请联系销售调整容量。" : "The highest plan's custom-domain limit is reached. Contact sales to adjust capacity."}
                  </div>
                ) : (
                  <UpgradeGate
                    lang={lang}
                    currentPlan={tier.label}
                    requiredPlan={tier.id === "growth" ? "Scale" : "Growth"}
                    featureName={lang === "zh" ? "添加更多自定义域名" : "Add more custom domains"}
                    description={lang === "zh"
                      ? `当前套餐最多使用 ${tier.maxSendingDomains} 个自定义域名。升级后可以保留现有域名并增加独立品牌或子域。`
                      : `Your plan supports ${tier.maxSendingDomains} custom domain(s). Upgrading keeps existing domains and adds capacity for more brands or subdomains.`}
                    compact
                  />
                )
              )}
            </>
          )}
        </CardContent>
      </Card>

      <Card id="reply-to" className="scroll-mt-24">
        <CardHeader>
          <CardTitle>{lang === "zh" ? "回复邮箱（Reply-To）" : "Reply-To inboxes"}</CardTitle>
          <CardDescription>
            {tier.id === "starter"
              ? (lang === "zh" ? "Starter 只能使用已验证的登录邮箱。" : "Starter uses only the verified owner login email.")
              : (lang === "zh" ? `已验证 ${verifiedReplyCount} / ${tier.maxReplyToAddresses}` : `${verifiedReplyCount} of ${tier.maxReplyToAddresses} verified`)}
          </CardDescription>
          <p className="text-xs text-muted-foreground">
            {lang === "zh"
              ? "Reply-To 只决定客户回复进入哪个邮箱，不参与身份认证。默认回复邮箱不能直接删除，请先选择替代项。"
              : "Reply-To only controls where customer replies arrive; it does not authenticate sending. The default Reply-To cannot be removed directly; select a replacement first."}
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          {tier.customSendingDomain ? (
            <form action={startReplyVerificationAction} className="flex max-w-xl flex-wrap items-end gap-3">
              <div className="min-w-56 flex-1"><Label htmlFor="reply-email">{lang === "zh" ? "新回复邮箱" : "New Reply-To email"}</Label><Input id="reply-email" name="email" type="email" className="mt-1" required /></div>
              <SubmitButton pendingText={lang === "zh" ? "处理中…" : "Processing…"}>{lang === "zh" ? "发送验证码" : "Send code"}</SubmitButton>
            </form>
          ) : (
            <UpgradeGate
              lang={lang}
              currentPlan={tier.label}
              requiredPlan="Growth"
              featureName={lang === "zh" ? "多个已验证回复邮箱" : "Multiple verified Reply-To inboxes"}
              description={lang === "zh"
                ? "Starter 只能把已验证登录邮箱作为 Reply-To。Growth 可验证 3 个回复邮箱，并按默认身份或 Stripe 账户选择。"
                : "Starter can only use the verified login email as Reply-To. Growth adds 3 verified reply inboxes with organization and Stripe-account defaults."}
              highlights={lang === "zh"
                ? ["3 个已验证 Reply-To", "按 Stripe 账户覆盖", "验证码确认所有权"]
                : ["3 verified Reply-To inboxes", "Per-Stripe-account overrides", "Code-verified ownership"]}
              compact
            />
          )}
          {replyPending && (
            <form action={verifyReplyAddressAction} className="flex max-w-xl flex-wrap items-end gap-3 rounded-lg border border-primary/20 bg-primary/5 p-4">
              <input type="hidden" name="email" value={replyPending} />
              <div className="min-w-56 flex-1"><Label htmlFor="reply-code">{lang === "zh" ? `输入发送到 ${replyPending} 的 6 位验证码` : `Enter the 6-digit code sent to ${replyPending}`}</Label><Input id="reply-code" name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} className="mt-1 font-mono text-lg tracking-[0.3em]" required /></div>
              <SubmitButton pendingText={lang === "zh" ? "处理中…" : "Processing…"}>{lang === "zh" ? "验证邮箱" : "Verify email"}</SubmitButton>
            </form>
          )}
          <div className="divide-y divide-border rounded-lg border border-border">
            {replies.map((reply) => (
              <div key={reply.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2"><p className="break-all text-sm font-medium">{reply.email}</p><StatusBadge status={reply.status} lang={lang} />{reply.isDefault && <Badge variant="success">{lang === "zh" ? "默认" : "Default"}</Badge>}</div>
                  <p className="mt-1 text-xs text-muted-foreground">{reply.verifiedAt ? `${lang === "zh" ? "验证时间" : "Verified"} ${new Date(reply.verifiedAt).toLocaleString()}` : (lang === "zh" ? "等待验证" : "Pending verification")}</p>
                </div>
                <div className="flex gap-2">
                  {reply.status === "verified" && !reply.isDefault && (
                    <form action={setDefaultReplyAddressAction}><input type="hidden" name="addressId" value={reply.id} /><SubmitButton size="sm" variant="outline" pendingText={lang === "zh" ? "处理中…" : "Processing…"}>{lang === "zh" ? "设为默认" : "Make default"}</SubmitButton></form>
                  )}
                  {!reply.isDefault && (
                    <form action={deleteReplyAddressAction}><input type="hidden" name="addressId" value={reply.id} /><SubmitButton size="sm" variant="ghost" pendingText={lang === "zh" ? "处理中…" : "Processing…"} confirmMessage={lang === "zh" ? "删除后该 Reply-To 将不能再用于发件。确定继续吗？" : "After removal this Reply-To can no longer be used for sending. Continue?"}>{lang === "zh" ? "删除" : "Remove"}</SubmitButton></form>
                  )}
                </div>
              </div>
            ))}
            {replies.length === 0 && <p className="p-4 text-sm text-muted-foreground">{lang === "zh" ? "尚无已验证回复邮箱。" : "No Reply-To address is configured yet."}</p>}
          </div>
          {tier.id !== "starter" && verifiedReplyCount >= tier.maxReplyToAddresses && (
            tier.id === "scale" ? (
              <div className="rounded-xl border border-warning/25 bg-warning/10 p-3 text-xs text-warning">
                {lang === "zh" ? "已达到当前最高套餐的 Reply-To 上限。请联系销售调整容量。" : "The highest plan's Reply-To limit is reached. Contact sales to adjust capacity."}
              </div>
            ) : (
              <UpgradeGate
                lang={lang}
                currentPlan={tier.label}
                requiredPlan={tier.id === "growth" ? "Scale" : "Growth"}
                featureName={lang === "zh" ? "添加更多已验证回复邮箱" : "Add more verified Reply-To inboxes"}
                description={lang === "zh"
                  ? `当前套餐最多保留 ${tier.maxReplyToAddresses} 个已验证 Reply-To。升级后可增加数量，现有地址继续保留。`
                  : `Your plan retains ${tier.maxReplyToAddresses} verified Reply-To inboxes. Upgrading adds capacity while keeping existing addresses.`}
                compact
              />
            )
          )}
        </CardContent>
      </Card>

      <Card id="stripe-overrides" className="scroll-mt-24">
          <CardHeader>
            <CardTitle>{lang === "zh" ? "按 Stripe 账户覆盖" : "Per-Stripe-account overrides"}</CardTitle>
            <CardDescription>{lang === "zh" ? "未覆盖时继承组织默认身份。修改身份会使自动发送授权暂停。" : "Accounts inherit the organization default unless overridden. Sender changes suspend auto-send authorizations."}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {!tier.customSendingDomain ? (
              <UpgradeGate
                lang={lang}
                currentPlan={tier.label}
                requiredPlan="Growth"
                featureName={lang === "zh" ? "按 Stripe 账户覆盖发件身份" : "Per-Stripe-account sender overrides"}
                description={lang === "zh"
                  ? "为不同 Stripe 账户设置不同品牌、From 和 Reply-To，同时保留组织默认身份。"
                  : "Use different brands, From addresses and Reply-To inboxes for each Stripe account while keeping an organization default."}
                highlights={lang === "zh"
                  ? ["按账户选择域名或邮箱", "独立 Reply-To", "身份变更自动暂停授权"]
                  : ["Choose a domain or mailbox per account", "Independent Reply-To", "Identity changes suspend authorization"]}
              />
            ) : activeConnections.length === 0 ? (
              <p className="rounded-lg border border-border bg-muted/30 p-4 text-sm text-muted-foreground">
                {lang === "zh" ? "连接至少一个 Stripe 账户后即可配置账户级发件覆盖。" : "Connect at least one Stripe account to configure account-level sender overrides."}
              </p>
            ) : (
              <>
            <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs leading-5 text-muted-foreground">
              {lang === "zh"
                ? "“继承组织”使用默认身份；“平台身份”使用 Oweline 平台 From；“自定义域名”只使用已就绪域名；“已连接邮箱”只使用真实测试通过的邮箱。非继承模式缺少对应资源时会阻止发送，不会自动改用平台身份。"
                : "Inherit uses the organization default; Platform uses Oweline's From; Custom domain uses only a ready domain; Connected mailbox uses only a live-tested mailbox. A non-inherit mode with a missing resource is blocked, never silently rerouted."}
            </div>
            {activeConnections.map((connection) => {
              const override = overrides.find((row) => row.connectionId === connection.id);
              return (
                <div key={connection.id} className="rounded-xl border border-border p-4">
                <form action={saveConnectionSenderOverrideAction} className="grid gap-3 md:grid-cols-2 lg:grid-cols-4 lg:items-end">
                  <input type="hidden" name="connectionId" value={connection.id} />
                  <div><Label>{lang === "zh" ? "Stripe 账户" : "Stripe account"}</Label><p className="mt-2 break-all text-sm font-medium">{connection.label || connection.stripeAccountId}</p></div>
                  <div><Label>{lang === "zh" ? "发件模式" : "Sender mode"}</Label><select name="mode" defaultValue={override?.mode ?? "inherit"} className="mt-1 block w-full rounded-md border border-input bg-card px-3 py-2 text-sm"><option value="inherit">{lang === "zh" ? "继承组织" : "Inherit"}</option><option value="platform">{lang === "zh" ? "平台身份" : "Platform"}</option><option value="custom_domain">{lang === "zh" ? "自定义域名" : "Custom domain"}</option><option value="mailbox">{lang === "zh" ? "已连接邮箱" : "Connected mailbox"}</option></select></div>
                  <div><Label>{lang === "zh" ? "域名" : "Domain"}</Label><select name="senderDomainId" defaultValue={override?.senderDomainId ?? ""} className="mt-1 block w-full rounded-md border border-input bg-card px-3 py-2 text-sm"><option value="">—</option>{readyDomains.map((d) => <option key={d.id} value={d.id}>{d.domain}</option>)}</select></div>
                  <div><Label>{lang === "zh" ? "发信邮箱" : "Sending mailbox"}</Label><select name="mailboxConnectionId" defaultValue={override?.mailboxConnectionId ?? ""} className="mt-1 block w-full rounded-md border border-input bg-card px-3 py-2 text-sm"><option value="">—</option>{mailboxDetails.filter((detail) => detail.ready).map(({ mailbox }) => <option key={mailbox.id} value={mailbox.id}>{mailbox.primaryEmail} · {mailbox.transportKind}</option>)}</select></div>
                  <div><Label>{lang === "zh" ? "回复邮箱" : "Reply-To"}</Label><select name="replyToAddressId" defaultValue={override?.replyToAddressId ?? ""} className="mt-1 block w-full rounded-md border border-input bg-card px-3 py-2 text-sm"><option value="">{lang === "zh" ? "继承默认" : "Inherit"}</option>{replies.filter((r) => r.status === "verified").map((r) => <option key={r.id} value={r.id}>{r.email}</option>)}</select></div>
                  <div><Label>{lang === "zh" ? "From 显示名" : "From name"}</Label><Input name="fromName" defaultValue={override?.fromName ?? ""} className="mt-1" /></div>
                  <div><Label>{lang === "zh" ? "地址前缀" : "Local part"}</Label><Input name="fromLocalPart" defaultValue={override?.fromLocalPart ?? ""} placeholder="billing" className="mt-1 font-mono text-xs" /></div>
                  <SubmitButton size="sm" pendingText={lang === "zh" ? "处理中…" : "Processing…"}>{lang === "zh" ? "保存覆盖" : "Save override"}</SubmitButton>
                </form>
                <form action={sendTestEmailAction} className="mt-3">
                  <input type="hidden" name="connectionId" value={connection.id} />
                  <SubmitButton size="sm" variant="outline" pendingText={lang === "zh" ? "处理中…" : "Processing…"}>{lang === "zh" ? "测试此 Stripe 账户身份" : "Test this Stripe identity"}</SubmitButton>
                </form>
                </div>
              );
            })}
              </>
            )}
          </CardContent>
      </Card>

      <Card id="test-delivery" className="scroll-mt-24">
        <CardHeader><CardTitle>{lang === "zh" ? "测试投递" : "Test delivery"}</CardTitle><CardDescription>{lang === "zh" ? "只发送到当前登录用户的已验证邮箱，并写入发件箱。" : "Sends only to the current user's verified email and records the result in the outbox."}</CardDescription></CardHeader>
        <CardContent><form action={sendTestEmailAction}><SubmitButton variant="outline" pendingText={lang === "zh" ? "处理中…" : "Processing…"}>{lang === "zh" ? "发送默认身份测试邮件" : "Send default identity test"}</SubmitButton></form></CardContent>
      </Card>

      <Card id="capabilities" className="scroll-mt-24">
        <CardHeader>
          <CardTitle>{lang === "zh" ? "当前通道能力" : "Current transport capabilities"}</CardTitle>
          <CardDescription>{lang === "zh" ? "根据当前实际发件身份展示能力边界；provider accepted 不等于最终 delivered。" : "Capabilities are based on the current sender identity; provider acceptance is not final delivery."}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <p><span className="font-medium">{lang === "zh" ? "投递事件" : "Delivery events"}:</span> {resolved.ok && resolved.identity.capabilities.deliveryEvents ? (lang === "zh" ? "支持" : "Yes") : (lang === "zh" ? "不支持" : "No")}</p>
          <p><span className="font-medium">{lang === "zh" ? "投诉事件" : "Complaint events"}:</span> {resolved.ok && resolved.identity.capabilities.complaintEvents ? (lang === "zh" ? "支持" : "Yes") : (lang === "zh" ? "不支持" : "No")}</p>
          <p><span className="font-medium">{lang === "zh" ? "保存到外部邮箱已发送" : "External Sent copy"}:</span> {resolved.ok && resolved.identity.capabilities.sentCopy ? (lang === "zh" ? "支持" : "Yes") : (lang === "zh" ? "不支持" : "No")}</p>
          <p><span className="font-medium">{lang === "zh" ? "读取客户回复" : "Read replies"}:</span> {lang === "zh" ? "不支持" : "No"}</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{lang === "zh" ? "暂停并停用发件身份" : "Pause and disable sending identities"}</CardTitle>
          <CardDescription>{lang === "zh" ? "这是安全退出操作，在只读或套餐过期状态下仍可使用。它会停止所有新客户邮件并暂停自动发送，但不会删除已连接邮箱的凭据。" : "A safety exit available even in read-only states. It stops new customer mail and suspends auto-send, but does not delete connected-mailbox credentials."}</CardDescription>
        </CardHeader>
        <CardContent>
          {org.sendingStatus === "active" ? (
            <form action={pauseSendingIdentityAction}>
              <SubmitButton variant="outline" pendingText={lang === "zh" ? "处理中…" : "Processing…"} confirmMessage={lang === "zh" ? "这会立即停止所有新客户邮件并暂停自动发送。确定继续吗？" : "This immediately stops all new customer mail and suspends automatic sending. Continue?"}>{lang === "zh" ? "立即暂停所有发件身份" : "Pause all sending identities"}</SubmitButton>
            </form>
          ) : org.sendingStatus === "user_paused" ? (
            <form action={resumeSendingAction}>
              <SubmitButton variant="outline" pendingText={lang === "zh" ? "处理中…" : "Processing…"}>{lang === "zh" ? "恢复发件" : "Resume sending"}</SubmitButton>
            </form>
          ) : (
            <p className="text-sm text-destructive">
              {lang === "zh"
                ? `发送已由平台锁定（${org.sendingStatus}）。用户不能自行恢复，请联系支持。`
                : `Sending is locked by the platform (${org.sendingStatus}). Users cannot resume it; contact support.`}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}


