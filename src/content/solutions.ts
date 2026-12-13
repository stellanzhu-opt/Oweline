import type { Lang } from "@/i18n";

type Solution = {
  title: string;
  heading: string;
  summary: string;
  steps: readonly [string, string][];
  sample: string;
  question: string;
  answer: string;
};

export const solutions = {
  "stripe-receivables-management": {
    en: {
      title: "Stripe Receivables Workspace for B2B SaaS",
      heading: "A receivables workspace for Stripe-powered B2B SaaS teams",
      summary: "Review failed and overdue invoices, choose the next action and keep customer commitments, tasks and payment evidence tied to the invoice.",
      steps: [
        ["Start with exceptions", "Connect Stripe read-only. Review open receivables and their recommended actions. An authentication problem may need a different response than an invoice with an active dispute."],
        ["Assign the next step", "In an enabled workspace, record the customer’s promise or invoice dispute and assign a follow-up task. Use the case history to see who last acted and what remains open."],
        ["Close the case with evidence", "Review the remaining balance, related Stripe payments and any verified external evidence. Keep currencies separate, and describe observed follow-up as an association."],
      ],
      sample: "A finance lead starts with a failed renewal, reviews its open balance, then assigns an internal task when the customer promises to pay on Friday.",
      question: "Which system handles invoicing and payments?",
      answer: "Stripe remains responsible for invoices, charging, refunds and native retries. Oweline connects read-only and records your team’s work around those invoices.",
    },
    zh: {
      title: "面向 B2B SaaS 的 Stripe 应收工作台",
      heading: "在同一个工作台处理 Stripe 应收账款异常",
      summary: "查看失败和逾期发票，确定下一步，将客户承诺、内部任务及付款证据关联到发票。",
      steps: [
        ["找出需处理的账款", "只读连接 Stripe，核对未结账款及建议动作。需要客户认证和存在争议的发票往往需要不同的处理方式。"],
        ["明确下一步", "在已启用的工作区记录客户承诺或争议，并安排跟进任务。案件历史显示已执行的操作和待办。"],
        ["以证据结案", "核对剩余余额、Stripe 付款和已核实的外部付款证据，按币种分别查看。付款前观察到跟进仅表示时间关联。"],
      ],
      sample: "财务负责人检查续费失败的剩余金额。客户承诺周五付款后，财务负责人安排内部跟进任务。",
      question: "发票和付款由哪个系统处理？",
      answer: "开票、扣款、退款和原生重试仍由 Stripe 处理。Oweline 只读连接，并记录团队在发票之外的处理工作。",
    },
  },
  "stripe-invoice-follow-up": {
    en: {
      title: "Stripe Invoice Follow-up Workflow for B2B Teams",
      heading: "Follow up on Stripe invoices with the current facts",
      summary: "Review the balance, payment context and holds, then decide whether to wait for a retry, contact the customer or assign an internal task.",
      steps: [
        ["Check whether Stripe can retry", "Inspect the latest invoice and payment context. If a retry is scheduled and supported, wait for it. If the facts are missing, review the case before drafting a reminder."],
        ["Act on the customer’s response", "Record a promise with an amount and date, or open an invoice dispute and investigate before resuming ordinary reminders. Track who owns the next action."],
        ["Review the actual message", "Use a draft suited to the invoice state. Check the recipient, outstanding amount and any verified Stripe-hosted link. Send manually or use a channel that meets Oweline’s policy and configuration checks."],
      ],
      sample: "A customer says the purchase order is missing. Record the dispute, pause ordinary reminders and assign a task to confirm the purchase order with the account owner.",
      question: "Can a draft be used when provider sending is unavailable?",
      answer: "In an enabled workspace you can review and copy it. After actually sending it through an appropriate mailbox, record manual confirmation separately from provider delivery.",
    },
    zh: {
      title: "面向 B2B 团队的 Stripe 发票跟进流程",
      heading: "根据发票的当前状态跟进 Stripe 账款",
      summary: "核对余额、付款上下文和暂停原因，再决定等待重试、联系客户或安排内部任务。",
      steps: [
        ["检查 Stripe 能否重试", "查看最新发票和付款上下文。若已安排可执行的重试，先等待重试。缺乏事实时，先审核账款再拟定回复。"],
        ["记录客户回应", "记录承诺金额和日期，或发起发票争议并在恢复普通提醒前核实。明确下一步由谁负责。"],
        ["审核实际跟进内容", "检查收件人、未付余额和已验证的 Stripe 托管链接。可手动发送，系统发送则取决于通道政策和配置。"],
      ],
      sample: "客户反馈缺少采购订单。团队记录争议、暂停普通提醒，并分派任务与客户负责人核对采购订单。",
      question: "邮件通道不可用时，还能使用草稿吗？",
      answer: "已启用的工作区可审核并复制草稿。通过合适的邮箱实际发送后，可单独记录人工确认，与供应商送达区分。",
    },
  },
  "stripe-payment-reconciliation": {
    en: {
      title: "Reconcile External Payments for Stripe Invoices",
      heading: "Reconcile bank transfers and external payments against Stripe invoices",
      summary: "Track reported and verified payments separately, preserve Stripe’s invoice status and retain the evidence behind each reconciliation.",
      steps: [
        ["Log what the customer reported", "Create an external payment record with the receipt reference, date, amount and currency. A reported payment stays pending until someone verifies it."],
        ["Check the amount against the evidence", "Match the bank reference or other evidence. Verify partial payments separately, and review remaining balances in the invoice currency. Investigate duplicate or conflicting references."],
        ["Read the ledger alongside Stripe", "An existing Stripe record and an external payment may describe the same payment. Review the linkage before counting it twice. A verified record in Oweline does not write back to Stripe."],
      ],
      sample: "A customer reports a €750 transfer for a €1,500 invoice. Review the reference and record the verified partial payment, then check Stripe separately for its status.",
      question: "Does verifying a bank transfer mark the Stripe invoice paid?",
      answer: "No. Oweline records the verification and its evidence. Stripe’s native invoice status remains as observed through the read-only connection.",
    },
    zh: {
      title: "核对 Stripe 发票的外部付款",
      heading: "将银行转账和外部付款与 Stripe 发票核对",
      summary: "分开跟踪已报告和已核实的付款，保留 Stripe 发票原始状态和每次核对的证据。",
      steps: [
        ["记录客户提交的信息", "使用收款参考号、日期、金额和币种创建外部付款记录。已报告的付款需等待核实。"],
        ["用证据核对金额", "匹配银行流水参考号或其他付款证据。分笔核实部分付款，以原发票币种核对余额，并调查重复或冲突的参考号。"],
        ["结合 Stripe 查看台账", "Stripe 记录和外部付款可能描述同一笔交易。确认关联后再计入统计。Oweline 中的核实记录不会写回 Stripe。"],
      ],
      sample: "客户称已为一张 1,500 欧元发票转账 750 欧元。核对参考号后记录已核实的部分付款，同时单独查看 Stripe 发票状态。",
      question: "核实银行转账会将 Stripe 发票标记为已付款吗？",
      answer: "不会。Oweline 记录核实结果及证据。Stripe 发票状态仍以只读连接观察到的数据为准。",
    },
  },
} satisfies Record<string, Record<Lang, Solution>>;

export type SolutionSlug = keyof typeof solutions;
export const solutionSlugs = Object.keys(solutions) as SolutionSlug[];
