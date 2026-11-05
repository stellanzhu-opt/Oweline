import type { Lang } from "@/i18n";
import type { DocGroup } from "./types";

export const gettingStarted: Record<Lang, DocGroup> = {
  en: {
    id: "getting-started",
    title: "Getting started",
    description: "Connect Stripe and run your first controlled recovery cycle.",
    items: [
      {
        slug: "what-is-oweline",
        title: "What Oweline does",
        summary: "The full path of a failed payment, from detection to recovered cash.",
        minutes: 3,
        figure: "flow",
        intro: "Oweline reads invoice and payment-failure data from Stripe and turns every failure into a reviewable follow-up workflow. It never creates invoices, never moves money and never replaces your billing system.",
        sections: [
          { heading: "How a failure becomes a recovery", paragraphs: [
            "Every synced failure lands in one of four categories: soft decline (retryable), expired card, hard decline (do not retry) or invoice unpaid.",
            "Each category runs the dunning rules you configured and produces email drafts. By default nothing is sent without your approval.",
            "When an invoice is paid within the attribution window, the dashboard records who resolved it: Stripe's own retry engine (stripe_auto) or an approved follow-up (our_flow).",
          ] },
          { heading: "What stays under your control", paragraphs: [
            "Approval is on by default for every category. Once a category has a track record of approved sends and recoveries, you can hand that single category to the engine through a scoped authorization - see Auto-send authorization.",
          ] },
        ],
        faq: [
          { q: "Can Oweline touch my money?", a: "No. The Stripe connection is read-only. Recovery happens because your customers receive a payment link or reminder and pay through Stripe - the same way they always would." },
        ],
      },
      {
        slug: "connect-stripe",
        title: "Connect Stripe",
        summary: "Paste a restricted key in Settings and sync your billing data.",
        minutes: 5,
        figure: "connect",
        intro: "Open Settings in the workspace sidebar. The Stripe connection card is the only place a key is entered. The connection is read-only: the key can read invoices, customers and charges, and can never move money.",
        prerequisites: ["Admin access to your Stripe account", "Access to the Settings page of your organization"],
        sections: [
          { heading: "Create the restricted key", steps: [
            { title: "In Stripe, open Developers > API keys", detail: "Click Create restricted key." },
            { title: "Grant Read access only", detail: "Check Read for Invoices, Customers and Charges. Leave everything else off." },
            { title: "Copy the key", detail: "It starts with rk_live_ or rk_test_. Never paste a full sk_ secret key." },
          ] },
          { heading: "Connect in Oweline", steps: [
            { title: "Paste the key", detail: "Settings > Stripe connection, field Restricted API key." },
            { title: "Confirm live connections", detail: "For a live key, tick the confirmation box before the button unlocks. Test keys skip this step." },
            { title: "Click Connect Stripe account", detail: "The first invoice sync starts immediately after the connection succeeds." },
          ] },
          { heading: "Add the webhook secret", paragraphs: [
            "On the same card, paste the signing secret of a Stripe webhook endpoint pointed at the URL shown. Failures then arrive within minutes. Without it, data still arrives on the reconciliation schedule - just slower.",
          ] },
        ],
        faq: [
          { q: "Where is my key stored?", a: "Encrypted, scoped to your organization, used only for reading data. Disconnecting deletes it immediately. To fully revoke access, also delete the restricted key in the Stripe dashboard." },
          { q: "How many Stripe accounts can I connect?", a: "Starter: 1, Growth: 3, Scale: 10. Add and label each account from the same card." },
        ],
      },
      {
        slug: "first-recovery",
        title: "Your first recovery cycle",
        summary: "Simulate a failure and walk the full rules > approvals > outbox path.",
        minutes: 6,
        figure: "approvals",
        intro: "Your first run does not need a real customer. Generate a simulated failure from Overview and watch it become an approval-ready email.",
        prerequisites: [
          "A connected Stripe account (or the local demo mode)",
          "At least one enabled dunning rule",
          "An active, tested sender identity and a verified Reply-To; Starter uses the verified owner login email",
          "Provider policy approval for customer sending; local development may use an explicit development-only override",
        ],
        sections: [
          { heading: "Generate a failure and run the cycle", steps: [
            { title: "Open Overview > Developer controls", detail: "Pick a failure type and run the simulation." },
            { title: "Click Run dunning cycle", detail: "Rules match the failure and create follow-up events." },
          ] },
          { heading: "Approve and send", steps: [
            { title: "Open Approvals", detail: "The queue shows customer, rule, tone and days overdue for the invoice." },
            { title: "Click Approve & send", detail: "The message enters Outbox only if the current sender identity, Reply-To, provider policy, billing state and sending limits all pass. If blocked, it stays in Approvals." },
          ] },
          { heading: "Watch the attribution", paragraphs: [
            "When the customer pays, the attribution card on the dashboard marks the recovery as our_flow. Payments resolved by Stripe's own retries are marked stripe_auto. Those two numbers decide when a category becomes eligible for auto-send.",
          ] },
        ],
        faq: [
          { q: "Why is the approval queue empty?", a: "Check that a matching rule is enabled, the dunning cycle has run, and the simulated failure type matches the rule's category and conditions." },
        ],
      },
    ],
  },
  zh: {
    id: "getting-started",
    title: "快速开始",
    description: "连接 Stripe，并完整跑通第一次可控回款流程。",
    items: [
      {
        slug: "what-is-oweline",
        title: "Oweline 做什么",
        summary: "一笔失败付款从被发现到被追回的完整路径。",
        minutes: 3,
        figure: "flow",
        intro: "Oweline 读取 Stripe 的发票与失败付款数据，把每次失败变成一条可审查的跟进流程。它不创建发票、不动钱，也不替代你的计费系统。",
        sections: [
          { heading: "失败如何变成回款", paragraphs: [
            "同步进来的失败付款先被归入四类：软拒付（可重试）、卡片过期、硬拒付（不可重试）、发票未付。",
            "每一类按你配置的催收规则生成邮件草稿；默认全部需要审批后才发送。",
            "发票在归因窗口内回款后，工作台会记录是谁解决的：Stripe 自动重试（stripe_auto）还是我们的跟进（our_flow）。",
          ] },
          { heading: "你始终保留的控制", paragraphs: [
            "所有类别默认需要审批。某一类积累足够的发送与回款记录后，可以单独对这一类开启带范围快照的自动发送——见「自动发送授权」。",
          ] },
        ],
        faq: [
          { q: "Oweline 会动我的钱吗？", a: "不会。Stripe 连接是只读的。回款来自客户按提醒中的链接正常付款，收款始终由 Stripe 完成。" },
        ],
      },
      {
        slug: "connect-stripe",
        title: "连接 Stripe",
        summary: "在设置页粘贴受限密钥，把账单数据接入工作台。",
        minutes: 5,
        figure: "connect",
        intro: "打开用户面板左侧的 Settings，Stripe 连接卡片是输入密钥的唯一入口。连接是只读的：密钥只能读发票、客户和扣款记录，永远无法动钱。",
        prerequisites: ["Stripe 账号的管理员权限", "所在组织的 Settings 页面访问权限"],
        sections: [
          { heading: "创建受限密钥", steps: [
            { title: "在 Stripe 打开 Developers > API keys", detail: "点击 Create restricted key。" },
            { title: "只授予 Read 权限", detail: "勾选 Invoices、Customers、Charges 的 Read，其余保持关闭。" },
            { title: "复制密钥", detail: "以 rk_live_ 或 rk_test_ 开头。不要粘贴完整的 sk_ 私钥。" },
          ] },
          { heading: "在 Oweline 完成连接", steps: [
            { title: "粘贴密钥", detail: "Settings > Stripe connection 卡片的 Restricted API key 字段。" },
            { title: "live 密钥需要确认", detail: "连接 live 密钥时先勾选确认框，按钮才会解锁；test 密钥没有这一步。" },
            { title: "点击 Connect Stripe account", detail: "连接成功后首次发票同步立即开始。" },
          ] },
          { heading: "补上 Webhook 签名密钥", paragraphs: [
            "在同一张卡片填入 Stripe Webhook 端点的签名密钥（端点指向卡片上显示的地址）。失败付款会在几分钟内推送进来；不填也能用，数据按定期对账节奏进入，只是慢一些。",
          ] },
        ],
        faq: [
          { q: "密钥存在哪里？", a: "加密存储、仅限你的组织、只用于读取数据。断开连接会立即删除密钥；要在 Stripe 侧彻底失效，还需回到 Stripe 后台删除该受限密钥。" },
          { q: "能连几个 Stripe 账户？", a: "Starter 1 个、Growth 3 个、Scale 10 个。在同一张卡片继续添加并命名区分。" },
        ],
      },
      {
        slug: "first-recovery",
        title: "第一条回款流程",
        summary: "用一次模拟失败，走完「规则 → 审批 → 发件箱」的完整链路。",
        minutes: 6,
        figure: "approvals",
        intro: "第一次运行不需要真实客户。在 Overview 用模拟入口生成一笔失败付款，观察它如何变成一封待审批的邮件。",
        prerequisites: [
          "已连接 Stripe（或使用本地演示模式）",
          "至少一条启用的催收规则",
          "已激活且通过测试的发件身份和已验证 Reply-To；Starter 使用所有者已验证的登录邮箱",
          "客户发送所需的服务商政策已获批；本地开发可使用明确的开发模式例外",
        ],
        sections: [
          { heading: "生成失败并运行周期", steps: [
            { title: "打开 Overview > Developer controls", detail: "选择一种失败类型并运行模拟。" },
            { title: "点击 Run dunning cycle", detail: "规则匹配这笔失败并生成跟进事件。" },
          ] },
          { heading: "审批并发送", steps: [
            { title: "打开 Approvals", detail: "队列里显示这笔发票的客户、规则、语气和逾期天数。" },
            { title: "点击 Approve & send", detail: "只有当前发件身份、Reply-To、服务商政策、账单状态和发送额度全部通过时，邮件才会进入 Outbox；否则事件留在审批队列。" },
          ] },
          { heading: "观察归因", paragraphs: [
            "客户付款后，工作台的归因卡片把这次回款记为 our_flow；Stripe 自己重试成功的记为 stripe_auto。这两个数字决定一个类别何时有资格开启自动发送。",
          ] },
        ],
        faq: [
          { q: "审批队列是空的？", a: "确认有启用的匹配规则、运行过 dunning cycle，且失败类型符合该规则的类别与条件。" },
        ],
      },
    ],
  },
};
