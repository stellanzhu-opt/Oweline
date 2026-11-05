import type { ReactNode } from "react";
import type { Lang } from "@/i18n";
import type { FigureKind } from "@/content/docs/types";
import { BrowserFrame, MockBadge, MockButton, MockDot, MockField, MockPanel, MockRow } from "./ui-mock";

type FigureProps = { lang: Lang };

function FlowFigure({ lang }: FigureProps) {
  const steps = lang === "zh"
    ? ["检测到失败", "归类", "规则生成草稿", "审批", "发送", "归因回款"]
    : ["Failure detected", "Classified", "Rules draft", "Approval", "Sent", "Attributed"];
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {steps.map((label, index) => (
        <span key={label} className="flex items-center gap-1.5">
          <span className={"rounded-md px-2.5 py-1.5 text-[11px] font-medium " + (index === 3 ? "bg-primary text-primary-foreground" : "border border-border bg-card text-foreground")}>{label}</span>
          {index < steps.length - 1 ? <span className="text-muted-foreground">→</span> : null}
        </span>
      ))}
    </div>
  );
}

function ConnectFigure({ lang }: FigureProps) {
  return (
    <MockPanel title={lang === "zh" ? "Settings · Stripe 连接" : "Settings · Stripe connection"}>
      <MockField label={lang === "zh" ? "受限 API 密钥" : "Restricted API key"} value="rk_live_ •••• ••••" />
      <MockRow>
        <MockBadge tone="ok">{lang === "zh" ? "只读 · 仅同步" : "Read-only · Sync only"}</MockBadge>
        <MockBadge tone="warn">{lang === "zh" ? "邮件需审批" : "Messages require approval"}</MockBadge>
        <span className="ml-auto"><MockButton variant="primary">{lang === "zh" ? "连接 Stripe 账户" : "Connect Stripe account"}</MockButton></span>
      </MockRow>
    </MockPanel>
  );
}

function OverviewFigure() {
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      <MockPanel><p className="text-[10px] text-muted-foreground">Overdue total</p><p className="text-lg font-bold">$12,480</p></MockPanel>
      <MockPanel><p className="text-[10px] text-muted-foreground">Recovered (7d)</p><p className="text-lg font-bold text-primary">$1,920</p></MockPanel>
      <MockPanel><p className="text-[10px] text-muted-foreground">Pending approvals</p><p className="text-lg font-bold">6</p></MockPanel>
    </div>
  );
}

function InvoicesFigure() {
  const rows = [
    ["INV-0182", "$340.00", "overdue"],
    ["INV-0183", "$1,250.00", "unpaid"],
    ["INV-0184", "$88.00", "paid"],
  ] as const;
  return (
    <MockPanel title="Invoices">
      {rows.map(([id, amount, status]) => (
        <MockRow key={id}>
          <span className="font-mono text-[11px]">{id}</span>
          <span className="ml-auto text-[11px] text-muted-foreground">{amount}</span>
          <MockBadge tone={status === "paid" ? "ok" : status === "overdue" ? "warn" : "muted"}>{status}</MockBadge>
        </MockRow>
      ))}
    </MockPanel>
  );
}

function BillingFigure() {
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      {[
        { name: "Starter", cap: "$40k" },
        { name: "Growth", cap: "$200k" },
        { name: "Scale", cap: "Custom" },
      ].map((tier) => (
        <MockPanel key={tier.name}>
          <p className="text-xs font-semibold">{tier.name}</p>
          <p className="mt-1 text-[10px] text-muted-foreground">{tier.cap}</p>
          <div className="mt-2 h-1.5 w-full rounded-full bg-muted"><div className="h-1.5 rounded-full bg-primary" style={{ width: tier.name === "Starter" ? "30%" : tier.name === "Growth" ? "55%" : "20%" }} /></div>
        </MockPanel>
      ))}
    </div>
  );
}

function QuotaFigure({ lang }: FigureProps) {
  return (
    <MockPanel title={lang === "zh" ? "配额状态" : "Quota status"}>
      <div className="h-2 w-full rounded-full bg-muted"><div className="h-2 rounded-full bg-amber-500" style={{ width: "86%" }} /></div>
      <MockRow>
        <MockDot label="86% of $40k" active />
        <span className="ml-auto text-[10px] text-muted-foreground">{lang === "zh" ? "宽限期剩余 12 天" : "Grace period: 12 days left"}</span>
      </MockRow>
    </MockPanel>
  );
}

function RulesFigure() {
  const rows = [["Day 0", "Reminder"], ["Day 7", "Follow-up"], ["Day 14", "Firm"], ["Day 30", "Final notice"]] as const;
  return (
    <MockPanel title="Rules · Soft decline">
      {rows.map(([day, tone]) => (
        <MockRow key={day}>
          <span className="font-mono text-[11px] font-semibold">{day}</span>
          <MockBadge tone={tone === "Final notice" ? "warn" : "muted"}>{tone}</MockBadge>
          <span className="ml-auto"><MockButton variant="ghost">{tone === "Final notice" ? "Edit" : "Edit"}</MockButton></span>
        </MockRow>
      ))}
    </MockPanel>
  );
}

function ConditionsFigure({ lang }: FigureProps) {
  return (
    <MockPanel title={lang === "zh" ? "Conditions" : "Conditions"}>
      <div className="grid gap-2 sm:grid-cols-3">
        <MockField label={lang === "zh" ? "金额下限" : "Min amount"} value="$500" />
        <MockField label={lang === "zh" ? "客户范围" : "Customer scope"} value={lang === "zh" ? "仅新客户" : "New customers"} />
        <MockField label="Metadata" value="region = us-east" />
      </div>
      <MockRow><MockBadge tone="ok">{lang === "zh" ? "Growth 及以上可用" : "Growth and above"}</MockBadge></MockRow>
    </MockPanel>
  );
}

function AutosendFigure({ lang }: FigureProps) {
  return (
    <MockPanel title={lang === "zh" ? "自动发送授权" : "Auto-send authorization"}>
      <MockRow><MockDot label="Day 0 · polite" /><MockDot label="Day 7 · firm" /><MockDot label="Day 14 · final" /></MockRow>
      <MockRow><span className="text-[11px]">{lang === "zh" ? "收件人上限 10 · 模板快照已锁定" : "Recipient cap 10 · template snapshot locked"}</span><MockBadge tone="ok" >sha256 ✓</MockBadge></MockRow>
      <MockRow>
        <MockDot label={lang === "zh" ? "持续授权指示" : "Standing instruction"} />
        <MockDot label={lang === "zh" ? "责任确认" : "Responsibility"} />
        <span className="ml-auto"><MockButton variant="primary">{lang === "zh" ? "授权并启用" : "Authorize and enable"}</MockButton></span>
      </MockRow>
    </MockPanel>
  );
}

function ApprovalsFigure({ lang }: FigureProps) {
  return (
    <MockPanel title={lang === "zh" ? "Approvals · 待审批 2" : "Approvals · 2 pending"}>
      <MockRow><span className="text-[11px] font-medium">Acme Corp · $340 · Day 7</span><span className="ml-auto"><MockButton variant="primary">{lang === "zh" ? "批准并发送" : "Approve & send"}</MockButton></span></MockRow>
      <MockRow><span className="text-[11px] font-medium">Northwind · $88 · Day 0</span><span className="ml-auto"><MockButton variant="ghost">{lang === "zh" ? "跳过" : "Skip"}</MockButton></span></MockRow>
    </MockPanel>
  );
}

function OutboxFigure() {
  const rows = [["Acme Corp", "delivered", "ok"], ["Northwind", "sent", "muted"], ["Globex", "bounced", "warn"]] as const;
  return (
    <MockPanel title="Outbox">
      {rows.map(([name, state, tone]) => (
        <MockRow key={name}><span className="text-[11px] font-medium">{name}</span><span className="ml-auto"><MockBadge tone={tone as "ok" | "warn" | "muted"}>{state}</MockBadge></span></MockRow>
      ))}
    </MockPanel>
  );
}

function ChannelsFigure({ lang }: FigureProps) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <MockPanel title="Telegram">
        <MockField label="Bot token" value="••••••••" />
        <MockField label="Chat ID" value="-100…" />
      </MockPanel>
      <MockPanel title={"Slack · " + (lang === "zh" ? "Growth 及以上" : "Growth+")}>
        <MockField label="Webhook URL" value="https://hooks.slack.com/…" />
        <MockRow><MockButton variant="primary">{lang === "zh" ? "发送测试" : "Send test"}</MockButton></MockRow>
      </MockPanel>
    </div>
  );
}

function SecurityFigure({ lang }: FigureProps) {
  return (
    <MockPanel title={lang === "zh" ? "安全设置" : "Security"}>
      <div className="flex items-center gap-3">
        <div className="grid size-16 shrink-0 place-items-center rounded-md border border-border bg-muted text-[10px] text-muted-foreground">QR</div>
        <div className="flex-1 space-y-1.5">
          <MockRow><MockDot label="TOTP" active /><span className="ml-auto"><MockBadge tone="ok">{lang === "zh" ? "已启用" : "Enabled"}</MockBadge></span></MockRow>
          <MockRow><MockDot label={lang === "zh" ? "恢复码 ×8" : "Recovery codes ×8"} /><MockButton variant="ghost">{lang === "zh" ? "重新生成" : "Regenerate"}</MockButton></MockRow>
        </div>
      </div>
    </MockPanel>
  );
}

function SignupFigure({ lang }: FigureProps) {
  return (
    <MockPanel title={lang === "zh" ? "注册" : "Sign up"}>
      <MockRow><MockButton variant="primary">{lang === "zh" ? "使用 Google 继续" : "Continue with Google"}</MockButton></MockRow>
      <p className="text-center text-[10px] text-muted-foreground">{lang === "zh" ? "或" : "or"}</p>
      <MockField label="Email" value="you@company.com" />
      <MockRow><MockButton variant="ghost">{lang === "zh" ? "发送验证码" : "Email me a code"}</MockButton></MockRow>
    </MockPanel>
  );
}

function WebhooksFigure() {
  return (
    <MockPanel title="Webhooks">
      <MockRow><span className="font-mono text-[11px]">https://api.example.com/hooks</span><MockBadge tone="ok">delivered</MockBadge></MockRow>
      <MockRow><MockDot label="invoice.paid" active /><MockDot label="dunning.paused" /><MockDot label="approval.created" active /></MockRow>
      <MockRow><MockField label="X-Oweline-Signature" value="sha256=…" /></MockRow>
    </MockPanel>
  );
}

const FIGURES: Record<FigureKind, (props: FigureProps) => ReactNode> = {
  flow: FlowFigure,
  connect: ConnectFigure,
  overview: OverviewFigure,
  invoices: InvoicesFigure,
  billing: BillingFigure,
  quota: QuotaFigure,
  rules: RulesFigure,
  conditions: ConditionsFigure,
  autosend: AutosendFigure,
  approvals: ApprovalsFigure,
  outbox: OutboxFigure,
  channels: ChannelsFigure,
  security: SecurityFigure,
  signup: SignupFigure,
  webhooks: WebhooksFigure,
};

export function DocFigure({ kind, lang }: { kind: FigureKind; lang: Lang }) {
  const Figure = FIGURES[kind];
  return <>{Figure({ lang })}</>;
}

export function DocFigureFrame({ kind, lang }: { kind: FigureKind; lang: Lang }) {
  const caption = lang === "zh" ? "界面示意图" : "Interface illustration";
  const urlByKind: Partial<Record<FigureKind, string>> = {
    connect: "www.oweline.com/dashboard/settings/connections",
    invoices: "www.oweline.com/dashboard/invoices",
    billing: "www.oweline.com/dashboard/billing",
    quota: "www.oweline.com/dashboard/billing",
    rules: "www.oweline.com/dashboard/rules",
    approvals: "www.oweline.com/dashboard/approvals",
    outbox: "www.oweline.com/dashboard/outbox",
    channels: "www.oweline.com/dashboard/settings",
    security: "www.oweline.com/dashboard/settings/security",
    signup: "www.oweline.com/signup",
    webhooks: "www.oweline.com/dashboard/settings/automation",
    overview: "www.oweline.com/dashboard",
  };
  const url = urlByKind[kind];
  const body = <DocFigure kind={kind} lang={lang} />;
  return (
    <figure className="my-6">
      {url ? <BrowserFrame url={url}>{body}</BrowserFrame> : body}
      <figcaption className="mt-2 text-center text-[11px] text-muted-foreground">{caption}</figcaption>
    </figure>
  );
}
