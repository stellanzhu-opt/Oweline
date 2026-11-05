import type { Lang } from "@/i18n";
import type { DocGroup } from "./types";

export const approvalsSending: Record<Lang, DocGroup> = {
  en: {
    id: "approvals-sending",
    title: "Approvals and sending",
    description: "Review queued messages, track delivery and control who receives them.",
    items: [
      {
        slug: "approval-queue",
        title: "Approval queue",
        summary: "Review, edit and release every message before it reaches a customer.",
        minutes: 4,
        figure: "approvals",
        intro: "Every rule starts with approval required. The queue collects all drafted follow-ups across categories so you can clear them in one pass.",
        prerequisites: ["Run at least one dunning cycle", "Access to the Approvals page"],
        sections: [
          { heading: "Clear the queue", steps: [
            { title: "Open Approvals", detail: "Each row shows the customer, invoice, category, tone and days overdue." },
            { title: "Click View to preview", detail: "Inspect the rendered email exactly as the customer would receive it, including the brand footer and unsubscribe link." },
            { title: "Click Approve & send", detail: "The message moves to the Outbox and sends within the next cycle minute. Skip removes the draft without sending." },
          ] },
          { heading: "Batch by tone", paragraphs: [
            "For recurring, low-risk categories, approve an entire tone group at once instead of row by row. The batch button shows exactly how many messages it will release.",
            "High-risk categories such as hard declines should stay on row-by-row review until you are confident in the copy.",
          ] },
        ],
        faq: [
          { q: "A message was skipped by mistake", a: "It will not resend automatically for the same failure. The next rule in the sequence will still fire on its scheduled day." },
        ],
      },
      {
        slug: "outbox-states",
        title: "Outbox and delivery states",
        summary: "Read accepted, delivered, delayed, bounced, complained, unknown and failed states.",
        minutes: 3,
        figure: "outbox",
        intro: "The Outbox is the single source of truth for what was sent. Every message carries its full lifecycle status.",
        prerequisites: ["At least one approved send"],
        sections: [
          { heading: "Read the states", paragraphs: [
            "queued waits for a send window; sending means a worker holds the delivery attempt; sent or accepted means the provider took the message but does not prove final delivery.",
            "delivered, delivery_delayed, bounced and complained are provider events. unknown means the request may have reached the provider but the result cannot be confirmed. failed means a definitive rejection or exhausted retry policy.",
          ] },
          { heading: "Check the transport", steps: [
            { title: "Open Outbox", detail: "Review the Transport column before interpreting a status. Resend domains can supply delivery and complaint events; Gmail, Microsoft and SMTP may stop at accepted." },
            { title: "Click View on any row", detail: "Re-read the exact content sent, with the actual From, Reply-To and timestamps." },
          ] },
          { heading: "Use bounced and complained data", paragraphs: [
            "A bounced address is excluded from future sends automatically. A complaint suppresses the customer immediately - respect that signal and never re-add the address manually.",
          ] },
        ],
        faq: [
          { q: "Accepted but not delivered for hours?", a: "For a Resend-managed domain, check domain health and DNS. Gmail, Microsoft and SMTP may not return a final delivery event. unknown is never treated as success or retried through another transport automatically." },
        ],
      },
      {
        slug: "recipients-suppression",
        title: "Recipients and suppression",
        summary: "Who gets the email, in what order, and who never will.",
        minutes: 3,
        figure: "outbox",
        intro: "Every send picks recipients in a fixed order, deduplicates them and removes suppressed addresses before anything leaves.",
        prerequisites: ["Access to the Rules page"],
        sections: [
          { heading: "How recipients are picked", steps: [
            { title: "Primary address first", detail: "The customer's main email in Stripe." },
            { title: "Billing contact second", detail: "The invoice billing contact, if different." },
            { title: "Rule-level extras last", detail: "Additional recipients configured on the rule, for example your AP contact." },
          ] },
          { heading: "Caps and suppression", paragraphs: [
            "After deduplication the list is trimmed to your plan cap: Starter 3, Growth 10, Scale 20 per email. Suppressed addresses - unsubscribes, bounces, complaints - are removed first and never count against the cap.",
            "If every candidate is suppressed, the event is skipped and marked in the Outbox instead of sending to nobody.",
          ] },
        ],
        faq: [
          { q: "An AP contact asked to be added to every invoice email", a: "Add them as a rule-level recipient on the relevant category rules. They receive copies within your plan cap." },
        ],
      },
    ],
  },
  zh: {
    id: "approvals-sending",
    title: "审批与发送",
    description: "审核排队消息、追踪投递状态、控制收件人。",
    items: [
      {
        slug: "approval-queue",
        title: "审批队列",
        summary: "在邮件到达客户之前逐封或批量审核。",
        minutes: 4,
        figure: "approvals",
        intro: "每条规则默认需要审批。队列汇集所有类别的草稿，让你一次性清空。",
        prerequisites: ["至少运行过一次催收周期", "可以访问 Approvals 页面"],
        sections: [
          { heading: "清空队列", steps: [
            { title: "打开 Approvals", detail: "每行显示客户、发票、类别、语气和逾期天数。" },
            { title: "点击 View 预览", detail: "按客户实际收到的效果查看渲染后的邮件，包括品牌页脚和退订链接。" },
            { title: "点击 Approve & send", detail: "邮件进入 Outbox，在下一个发送窗口内发出。Skip 则作除草稿，不发送。" },
          ] },
          { heading: "按语气批量审批", paragraphs: [
            "对重复性强、风险低的类别，可以按语气整批批准，不必逐行处理。批量按钮会显示将释放的确切数量。",
            "硬拒付这类高风险类别，建议保持逐行审核，直到你对文案有把握。",
          ] },
        ],
        faq: [
          { q: "误点了 Skip 会重发吗？", a: "同一笔失败不会自动重发。该序列的下一条规则仍会在到期日正常触发。" },
        ],
      },
      {
        slug: "outbox-states",
        title: "发件箱与投递状态",
        summary: "理解 accepted、delivered、delayed、bounced、complained、unknown 与 failed 等状态。",
        minutes: 3,
        figure: "outbox",
        intro: "Outbox 是已发内容的唯一权威记录，每封邮件都带完整生命周期状态。",
        prerequisites: ["至少发送过一封邮件"],
        sections: [
          { heading: "读懂状态", paragraphs: [
            "queued 表示等待发送窗口；sending 表示工作进程正在处理投递；sent 或 accepted 表示服务商已接受，但不证明最终送达。",
            "delivered、delivery_delayed、bounced、complained 是服务商事件；unknown 表示请求可能已到达服务商但结果无法确认；failed 表示明确拒绝或重试策略已耗尽。",
          ] },
          { heading: "先看发送通道", steps: [
            { title: "打开 Outbox", detail: "结合 Transport 列判断状态含义。Resend 托管域名可以提供送达和投诉事件；Gmail、Microsoft 与 SMTP 可能只到 accepted。" },
            { title: "点击任意行 View", detail: "回看实际 From、Reply-To、内容和时间戳。" },
          ] },
          { heading: "利用 bounced 与 complained 数据", paragraphs: [
            "弹回的地址会自动排除出后续发送。收到投诉的客户立即进入抑制名单——尊重这个信号，不要手动重新加回。",
          ] },
        ],
        faq: [
          { q: "显示 accepted 但几个小时没有 delivered？", a: "Resend 托管域名请检查域名健康状态和 DNS；Gmail、Microsoft 与 SMTP 可能不返回最终送达事件。unknown 永远不会被当作成功，也不会通过其他通道自动重发。" },
        ],
      },
      {
        slug: "recipients-suppression",
        title: "收件人与抑制名单",
        summary: "邮件发给谁、按什么顺序，以及谁永远不会收到。",
        minutes: 3,
        figure: "outbox",
        intro: "每次发送按固定顺序挑选收件人、去重并剔除被抑制的地址，之后才会发出。",
        prerequisites: ["可以访问规则页"],
        sections: [
          { heading: "收件人怎么选", steps: [
            { title: "优先客户主邮箱", detail: "Stripe 中该客户的主邮箱。" },
            { title: "其次账单联系人", detail: "发票上的账单联系人，如与主邮箱不同。" },
            { title: "最后规则级附加收件人", detail: "规则上配置的额外收件人，例如你的 AP 联系人。" },
          ] },
          { heading: "上限与抑制", paragraphs: [
            "去重后按套餐上限截断：Starter 每封 3 个、Growth 10 个、Scale 20 个。被抑制的地址——退订、弹回、投诉——先被剔除，不占名额。",
            "如果所有候选地址都被抑制，事件标记为跳过并记录在 Outbox，不会发送给空名单。",
          ] },
        ],
        faq: [
          { q: "AP 联系人希望出现在每封发票邮件里", a: "在相关类别规则上把他加为规则级收件人，他会随每封邮件收到副本（受套餐上限约束）。" },
        ],
      },
    ],
  },
};
