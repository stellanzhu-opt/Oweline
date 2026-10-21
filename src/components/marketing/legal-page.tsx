import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { SiteNav } from "@/components/site-nav";
import { SiteFooter } from "@/components/site-footer";
import { Badge, Button, Card } from "@/components/ui";
import { getLang } from "@/i18n";

type LegalKey = "privacy" | "terms" | "dpa";

const CONTENT = {
  en: {
    privacy: {
      title: "Privacy Policy",
      updated: "Last updated: 2026-10-21",
      intro: "This page describes the intended production privacy posture. It is a template pending legal review and is not yet a final executed policy.",
      sections: [
        { title: "Data we process", paragraphs: ["Organization and user account data required to operate the workspace.", "Stripe invoice, customer and payment-failure data pulled through read-only Connect authorization.", "Follow-up drafts, approvals, delivery events and outbox records needed for auditability.", "Aggregate health-check data used to generate a shareable report."] },
        { title: "What we do not do", paragraphs: ["We do not move funds, change invoice amounts or perform Stripe payout actions.", "We do not use customer financial records as training input for third-party AI models.", "We do not show one organization's invoices, rules or outbox to another organization."] },
        { title: "Data retention and deletion", paragraphs: ["Production retention periods, backup windows and deletion guarantees require legal review before launch.", "Dashboard data can be exported as CSV. Suppression records persist so an unsubscribe request is honored across future sends."] },
        { title: "Subprocessors", paragraphs: ["The initial production stack may process data through Stripe for payments data, Resend for transactional email, Telegram Bot API for internal notifications and the selected database hosting provider. A final subprocessor list must be reviewed before production launch."] },
      ],
    },
    terms: {
      title: "Terms of Service",
      updated: "Last updated: 2026-10-21",
      intro: "This template explains the service relationship in plain language. It is pending legal review and is not a final executed agreement.",
      sections: [
        { title: "Scope of service", paragraphs: ["ChargeRecover provides a Stripe recovery workflow: read-only data ingestion, failure classification, dunning drafts, approvals, notifications and recovery reporting.", "It is not a debt collector, law firm, payment processor, bookkeeping system or guaranteed revenue service."] },
        { title: "Your responsibilities", paragraphs: ["You must have permission to connect the Stripe account and process the data loaded into the workspace.", "You are responsible for reviewing outbound messages when approval is required, honoring applicable customer communications rules and configuring lawful cadences."] },
        { title: "No guaranteed recovery amount", paragraphs: ["Recovery estimates are illustrative. Actual recovery depends on customer behavior, invoice terms, Stripe retry outcomes, product/service disputes and account context."] },
        { title: "Availability and support", paragraphs: ["The local review build is provided for evaluation. Production uptime commitments and support response times depend on the selected plan and the final commercial agreement."] },
      ],
    },
    dpa: {
      title: "Data Processing Agreement",
      updated: "Template version: 2026-10-21",
      intro: "This is a draft framework for a production DPA. It must be completed and executed with counsel before processing live customer data.",
      sections: [
        { title: "Roles", paragraphs: ["When you use ChargeRecover, you are the controller of customer and invoice data you authorize from your Stripe account. ChargeRecover acts as a processor for those records.", "ChargeRecover remains the controller of account authentication, workspace configuration and operational audit data."] },
        { title: "Processing instructions", paragraphs: ["Data is processed to sync invoices and failures, classify recovery reasons, prepare follow-ups, record approvals, deliver notifications and produce reports.", "We do not materially change processing instructions without notice and an updated agreement."] },
        { title: "Security controls", paragraphs: ["Expected controls include tenant-scoped queries, ownership checks on mutations, event-id idempotency, least-privilege Stripe scopes, encrypted secrets and audit-oriented delivery records.", "The production security assessment must be completed before launch."] },
        { title: "Subprocessors and transfers", paragraphs: ["Subprocessors, transfer mechanisms and breach-notification timelines require a final legal review. The current implementation uses Stripe, Resend, Telegram Bot API and a database hosting provider in production mode."] },
      ],
    },
  },
  zh: {
    privacy: {
      title: "隐私政策",
      updated: "最后更新：2026-10-21",
      intro: "本页描述计划中的生产环境隐私处理方式。目前为待法务审查的模板，不是最终生效政策。",
      sections: [
        { title: "我们处理的数据", paragraphs: ["运营工作区所需的组织与用户账号数据。", "通过 Stripe Connect 只读授权拉取的发票、客户与失败付款数据。", "为保证可审计性所需的跟进草稿、审批、投递事件与发件箱记录。", "生成可分享报告所需的聚合健康检查数据。"] },
        { title: "我们不会做的事", paragraphs: ["我们不会移动资金、修改发票金额，也不执行 Stripe 提现操作。", "我们不会把客户财务记录用作第三方 AI 模型的训练输入。", "我们不会把一个组织的发票、规则或发件箱展示给另一个组织。"] },
        { title: "数据保留与删除", paragraphs: ["生产环境的保留周期、备份窗口与删除承诺需要在上线前完成法务审查。", "后台数据可通过 CSV 导出。抑制记录会持续保留，以确保退订请求在后续发送中始终生效。"] },
        { title: "子处理方", paragraphs: ["初始生产栈可能通过 Stripe 处理支付数据、Resend 发送事务邮件、Telegram Bot API 发送内部通知，以及选定的数据库托管服务。最终子处理方列表需要在上线前审查。"] },
      ],
    },
    terms: {
      title: "服务条款",
      updated: "最后更新：2026-10-21",
      intro: "本模板用平实语言说明服务关系。目前待法务审查，不是最终生效协议。",
      sections: [
        { title: "服务范围", paragraphs: ["ChargeRecover 提供 Stripe 回款工作流：只读数据接入、失败分类、催收草稿、审批、通知与回款报表。", "它不是催收公司、律师事务所、支付处理商、记账系统，也不承诺保证回款金额。"] },
        { title: "你的责任", paragraphs: ["你必须有权连接对应 Stripe 账号，并处理载入工作区的数据。", "你负责审核需要审批的外发内容，遵守适用的客户沟通规则，并配置合法的催收节奏。"] },
        { title: "不保证回款金额", paragraphs: ["回款估算仅作参考。实际结果取决于客户行为、发票条款、Stripe 重试结果、产品或服务争议以及账户背景。"] },
        { title: "可用性与支持", paragraphs: ["本地审核版仅用于评估。生产环境可用性承诺与支持响应时间取决于所选套餐及最终商务协议。"] },
      ],
    },
    dpa: {
      title: "数据处理协议",
      updated: "模板版本：2026-10-21",
      intro: "这是生产环境 DPA 的草拟框架。在处理真实客户数据之前，必须与法律顾问完成并签署。",
      sections: [
        { title: "角色划分", paragraphs: ["使用 ChargeRecover 时，你是对从 Stripe 账号授权的发票与客户数据负有控制责任的一方；ChargeRecover 对这些记录承担处理责任。", "ChargeRecover 对账号认证、工作区配置和运营审计数据承担控制责任。"] },
        { title: "处理指令", paragraphs: ["数据处理用于同步发票与失败记录、分类回款原因、准备跟进内容、记录审批、发送通知并生成报表。", "如果没有通知并更新协议，我们不会实质性变更处理指令。"] },
        { title: "安全控制", paragraphs: ["预期控制包括租户级查询、变更前归属校验、事件 ID 幂等、最小权限 Stripe 授权、加密密钥存储以及面向审计的投递记录。", "上线前必须完成生产安全评估。"] },
        { title: "子处理方与跨境传输", paragraphs: ["子处理方、跨境传输机制与安全事件通知时间需要最终法务确认。当前生产实现使用 Stripe、Resend、Telegram Bot API 与数据库托管服务。"] },
      ],
    },
  },
} as const;

export default async function LegalPage({ kind }: { kind: LegalKey }) {
  const lang = await getLang();
  const copy = CONTENT[lang][kind];
  return (
    <div className="min-h-screen bg-background">
      <SiteNav lang={lang} />
      <main id="main-content" className="pb-20 pt-32 md:pt-40">
        <article className="mx-auto max-w-3xl px-5 md:px-8">
          <Badge variant="outline">{copy.updated}</Badge>
          <h1 className="mt-5 text-4xl font-bold tracking-[-0.035em] md:text-5xl">{copy.title}</h1>
          <p className="mt-5 text-lg leading-8 text-muted-foreground">{copy.intro}</p>
          <div className="mt-10 space-y-9">
            {copy.sections.map((section) => (
              <section key={section.title}>
                <h2 className="text-2xl font-bold tracking-tight">{section.title}</h2>
                {section.paragraphs.map((paragraph) => <p key={paragraph} className="mt-4 text-[15px] leading-8 text-muted-foreground">{paragraph}</p>)}
              </section>
            ))}
          </div>
          <Card className="mt-14 border-primary/20 bg-primary/5 p-6">
            <h2 className="text-xl font-bold">{lang === "zh" ? "先测试工作流" : "Try the workflow first"}</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{lang === "zh" ? "在决定商业条款之前，可以先运行免费应收健康检查。" : "Run a free receivables health check before deciding on commercial terms."}</p>
            <Link href="/audit" className="mt-5 inline-block"><Button>{lang === "zh" ? "运行免费检查" : "Run free health check"}<ArrowRight /></Button></Link>
          </Card>
        </article>
      </main>
      <SiteFooter lang={lang} />
    </div>
  );
}
