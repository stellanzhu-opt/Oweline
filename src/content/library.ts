import type { Lang } from "@/i18n";

type Section = { heading: string; paragraphs: string[] };
type DocItem = { slug: string; title: string; summary: string; minutes: number; sections: Section[] };
type DocGroup = { id: string; title: string; description: string; items: DocItem[] };
type Playbook = { slug: string; category: string; title: string; summary: string; minutes: number; date: string; sections: Section[] };
type Changelog = { version: string; date: string; title: string; summary: string; sections: Section[] };

export const docs: Record<Lang, DocGroup[]> = {
  en: [
    {
      id: "getting-started", title: "Getting started", description: "Connect Stripe and run your first controlled recovery workflow.",
      items: [
        { slug: "what-is-chargerecover", title: "What is ChargeRecover?", summary: "The product in one page: Stripe data, failure triage, approval-first follow-up and recovery attribution.", minutes: 3, sections: [
          { heading: "A recovery layer, not an invoicing system", paragraphs: ["ChargeRecover reads invoice and payment-failure data from Stripe. It does not create invoices, move money or replace your billing system.", "The product turns a failed payment into a reviewable workflow: classify the reason, choose a cadence, draft the message, approve it and attribute any later recovery."] },
          { heading: "What stays under your control", paragraphs: ["Approval is required by default. The system creates drafts and queues them; your team decides what reaches a customer.", "You can later delegate auto-send one failure category at a time after reviewing its performance."] },
        ] },
        { slug: "connect-stripe", title: "Connect Stripe", summary: "What the OAuth flow requests and how to verify the connection.", minutes: 4, sections: [
          { heading: "Read-only access", paragraphs: ["The Stripe Connect flow requests read-only invoice, customer and payment data. ChargeRecover never requests a payment or payout action.", "In the local demo build, use the mock connect button in Settings to exercise the same connection state without an external Stripe account."] },
          { heading: "After connecting", paragraphs: ["Run Sync now from Overview or wait for the scheduled reconciliation job. The dashboard will show invoices, aging, failure categories and recovery attribution."] },
        ] },
        { slug: "first-recovery", title: "Your first recovery", summary: "A safe path from demo failure to approved outbox message.", minutes: 5, sections: [
          { heading: "Generate a scenario", paragraphs: ["Use Developer controls on Overview to simulate a failed payment. The event goes through the same provider boundary used by the live integration."] },
          { heading: "Run the cycle", paragraphs: ["Run the dunning cycle. Rules create events, pause checks run, and approval-required messages enter the queue. Approve one in Approvals, then inspect the rendered email in Outbox."] },
        ] },
      ],
    },
    {
      id: "failure-handling", title: "Failure handling", description: "Understand decline codes and the action each category deserves.",
      items: [
        { slug: "decline-codes", title: "Decline code basics", summary: "How Stripe codes become four actionable recovery categories.", minutes: 4, sections: [
          { heading: "The four categories", paragraphs: ["Soft declines often indicate insufficient funds or a temporary issuer issue. Expired cards need updated payment details. Hard declines need a new payment method and should not be retried blindly. Invoice unpaid means a hosted invoice reached its due state without payment."] },
          { heading: "Why classification matters", paragraphs: ["A hard decline and an insufficient-funds event should not receive the same email. Classification changes the cadence, tone, retry recommendation and approval threshold."] },
        ] },
        { slug: "retry-logic", title: "Retry logic", summary: "Where Stripe's retries end and your follow-up begins.", minutes: 3, sections: [
          { heading: "Do not duplicate Stripe", paragraphs: ["ChargeRecover does not pretend to be a second retry engine. It observes Stripe's attempt history and uses follow-up when a retry is unlikely to help or has already failed."] },
          { heading: "Attribution", paragraphs: ["A payment resolved by Stripe's retry engine is marked stripe_auto. A payment resolved after an approved follow-up is marked our_flow. Dashboard percentages use those labels."] },
        ] },
      ],
    },
    {
      id: "dunning-rules", title: "Dunning rules", description: "Configure timing, tone, recipients and approval requirements.",
      items: [
        { slug: "cadence-basics", title: "Cadence basics", summary: "The default Day 0 / 7 / 14 / 30 sequence and when to change it.", minutes: 5, sections: [
          { heading: "Start conservative", paragraphs: ["The default templates keep early messages short and informational. Firmer language and final notices require more evidence and, by default, human approval."] },
          { heading: "Pause conditions", paragraphs: ["The engine pauses when an invoice is paid or void, a dispute is active, the customer unsubscribes, the recipient hit the 24-hour frequency cap, or a promise-to-pay date is still in the future."] },
        ] },
        { slug: "approval-queue", title: "Approval queue", summary: "Review, skip, hold and batch-approve without losing invoice-level safety.", minutes: 4, sections: [
          { heading: "What approval means", paragraphs: ["Approval moves an event into the send path. It does not bypass payment, dispute, unsubscribe or frequency checks; those are evaluated again at send time."] },
          { heading: "Batch approval", paragraphs: ["Batch actions are grouped by tone and still run per-invoice pause checks. This reduces queue pileup without ignoring account-level safety."] },
        ] },
      ],
    },
    {
      id: "channels", title: "Channels", description: "Email, Telegram and the status of additional delivery channels.",
      items: [
        { slug: "email-setup", title: "Email setup", summary: "Mock outbox versus live Resend delivery.", minutes: 4, sections: [
          { heading: "Mock mode", paragraphs: ["Mock mode writes the fully rendered email to the local outbox. No external message is sent. Use this to review copy, personalization and unsubscribe links."] },
          { heading: "Live mode", paragraphs: ["Live mode sends through Resend with a verified domain. The brand name, Reply-To and unsubscribe URL are applied by the provider adapter."] },
        ] },
        { slug: "telegram-setup", title: "Telegram setup", summary: "Use internal Telegram alerts for high-priority failures.", minutes: 3, sections: [
          { heading: "Internal, not customer-facing", paragraphs: ["Telegram is used for internal finance notifications. Customer emails remain the primary collection channel in the current release."] },
          { heading: "Notification routing", paragraphs: ["Create a notification target in Settings. Large failures and approval digests can be routed to the configured chat."] },
        ] },
      ],
    },
    {
      id: "billing-security", title: "Billing & security", description: "Trials, plans, data boundaries and export behavior.",
      items: [
        { slug: "plans-and-trial", title: "Plans and trial", summary: "How the 14-day trial and read-only state work.", minutes: 3, sections: [
          { heading: "Trial", paragraphs: ["New accounts start with full access for 14 days without a card. When the trial expires, the workspace becomes read-only until a paid plan is selected."] },
          { heading: "Plan limits", paragraphs: ["Paid plans differ by monthly invoice volume, rule count, advanced routing and operational support. Core recovery features are available on every paid tier."] },
        ] },
        { slug: "data-isolation", title: "Data isolation", summary: "How organization scoping protects multi-client workspaces.", minutes: 4, sections: [
          { heading: "Query scope", paragraphs: ["Invoices are reached through organization-owned Stripe connections. Rules and outbox rows are filtered directly by organization id. Actions re-check ownership before mutation."] },
          { heading: "Sharing", paragraphs: ["Audit reports use random tokens and contain aggregate health summaries. Dashboard routes require an authenticated session."] },
        ] },
        { slug: "export-and-delete", title: "Export and delete", summary: "CSV export, suppression list and data-retention expectations.", minutes: 3, sections: [
          { heading: "Export", paragraphs: ["Invoice CSV export is organization-scoped and neutralizes spreadsheet formula prefixes. Dashboard queries never cross organization boundaries."] },
          { heading: "Deletion", paragraphs: ["Production deletion and retention policies require legal review before launch. The current local build preserves data in .pgdata for review."] },
        ] },
      ],
    },
  ],
  zh: [
    {
      id: "getting-started", title: "快速开始", description: "连接 Stripe，并完成第一条可控回款流程。",
      items: [
        { slug: "what-is-chargerecover", title: "ChargeRecover 是什么？", summary: "一页理解产品：Stripe 数据、失败分类、审批优先跟进与回款归因。", minutes: 3, sections: [
          { heading: "回款层，不是开票系统", paragraphs: ["ChargeRecover 读取 Stripe 中的发票与失败付款数据。它不会创建发票、移动资金，也不替代你的账单系统。", "产品把失败付款转成可审核流程：识别原因、选择节奏、生成草稿、人工审批，并对后续回款进行归因。"] },
          { heading: "哪些控制权始终属于你", paragraphs: ["默认必须审批。系统只生成草稿并加入队列，由团队决定什么内容可以发给客户。", "只有在某类失败的表现经过验证后，你才可以逐类授权自动发送。"] },
        ] },
        { slug: "connect-stripe", title: "连接 Stripe", summary: "了解 OAuth 权限范围以及如何确认连接状态。", minutes: 4, sections: [
          { heading: "只读权限", paragraphs: ["Stripe Connect 流程只请求发票、客户与付款数据读取权限。ChargeRecover 不会请求付款或提现操作。", "本地演示版本可在设置页使用模拟连接按钮，无需外部 Stripe 账号即可体验相同状态。"] },
          { heading: "连接之后", paragraphs: ["在总览页点击立即同步，或等待定时对账任务。仪表盘会显示发票、账龄、失败分类和回款归因。"] },
        ] },
        { slug: "first-recovery", title: "第一条回款流程", summary: "从模拟失败到审批发件箱的安全路径。", minutes: 5, sections: [
          { heading: "生成场景", paragraphs: ["在总览页使用开发者控制模拟付款失败。事件会经过与真实集成相同的 provider 边界。"] },
          { heading: "运行催收周期", paragraphs: ["运行催收周期。规则会生成事件，暂停条件会执行，需要审批的内容进入队列。批准一条后，在发件箱中查看完整渲染邮件。"] },
        ] },
      ],
    },
    {
      id: "failure-handling", title: "失败处理", description: "理解拒付码，以及每类失败真正需要的动作。",
      items: [
        { slug: "decline-codes", title: "拒付码基础", summary: "Stripe 拒付码如何映射成四类可执行分类。", minutes: 4, sections: [
          { heading: "四类失败", paragraphs: ["软拒付通常由余额不足或发卡行临时问题导致。过期卡需要更新支付信息。硬拒付需要新支付方式，不能盲目重试。未付发票表示托管发票已到期但尚未支付。"] },
          { heading: "为什么分类重要", paragraphs: ["硬拒付与余额不足不应该收到同一封邮件。分类会改变节奏、语气、重试建议和审批阈值。"] },
        ] },
        { slug: "retry-logic", title: "重试逻辑", summary: "Stripe 重试在哪里结束，人工跟进从哪里开始。", minutes: 3, sections: [
          { heading: "不重复 Stripe", paragraphs: ["ChargeRecover 不是第二套重试引擎。它观察 Stripe 的尝试历史，并在重试不太可能有效或已经失败后启动跟进。"] },
          { heading: "归因", paragraphs: ["由 Stripe 重试解决的付款标记为 stripe_auto；审批跟进后解决的付款标记为 our_flow。仪表盘使用这些标记计算比例。"] },
        ] },
      ],
    },
    {
      id: "dunning-rules", title: "催收规则", description: "配置时间、语气、收件人和审批要求。",
      items: [
        { slug: "cadence-basics", title: "催收节奏基础", summary: "默认 Day 0 / 7 / 14 / 30 流程以及何时调整。", minutes: 5, sections: [
          { heading: "从保守策略开始", paragraphs: ["默认模板让早期消息简短、信息明确。更强硬的语气和最终通知需要更多证据，并默认需要人工审批。"] },
          { heading: "暂停条件", paragraphs: ["发票已付或作废、存在争议、客户退订、24 小时内触达频率超限，或承诺付款日期仍在未来时，引擎会暂停。"] },
        ] },
        { slug: "approval-queue", title: "审批队列", summary: "审核、跳过、暂缓与批量批准，同时保留发票级安全检查。", minutes: 4, sections: [
          { heading: "审批意味着什么", paragraphs: ["审批会把事件推进到发送路径，但不会绕过付款、争议、退订或频率检查；发送时这些条件会再次验证。"] },
          { heading: "批量批准", paragraphs: ["批量操作按语气分组，但仍逐张发票执行暂停检查。这样可以减少堆积，同时不忽略账户级安全条件。"] },
        ] },
      ],
    },
    {
      id: "channels", title: "触达通道", description: "邮件、Telegram 以及其他通道的最新状态。",
      items: [
        { slug: "email-setup", title: "邮件设置", summary: "模拟发件箱与 Resend 真实发送的区别。", minutes: 4, sections: [
          { heading: "模拟模式", paragraphs: ["模拟模式会把完整渲染的邮件写入本地发件箱，不会发送外部消息。适合审核文案、个性化与退订链接。"] },
          { heading: "真实模式", paragraphs: ["真实模式通过已验证域名的 Resend 发送。品牌名、Reply-To 和退订链接由 provider adapter 应用。"] },
        ] },
        { slug: "telegram-setup", title: "Telegram 设置", summary: "使用内部 Telegram 提醒处理高优先级失败。", minutes: 3, sections: [
          { heading: "内部通知，不面向客户", paragraphs: ["Telegram 用于内部财务提醒。当前版本中，客户邮件仍是主要催收通道。"] },
          { heading: "通知路由", paragraphs: ["在设置页创建通知目标。大额失败与审批摘要可发送到配置的聊天。"] },
        ] },
      ],
    },
    {
      id: "billing-security", title: "账单与安全", description: "试用、套餐、数据边界与导出行为。",
      items: [
        { slug: "plans-and-trial", title: "套餐与试用", summary: "14 天试用与只读状态如何工作。", minutes: 3, sections: [
          { heading: "试用", paragraphs: ["新账号无需信用卡即可完整访问 14 天。试用结束后，工作区转为只读，直到选择付费套餐。"] },
          { heading: "套餐限制", paragraphs: ["付费档差异主要在于月开票规模、规则数量、高级路由与运营支持。所有付费档都包含核心回款能力。"] },
        ] },
        { slug: "data-isolation", title: "数据隔离", summary: "组织级作用域如何保护多客户工作区。", minutes: 4, sections: [
          { heading: "查询范围", paragraphs: ["发票通过组织拥有的 Stripe 连接访问；规则和发件箱直接按组织 ID 过滤。所有操作在变更前都会重新校验归属。"] },
          { heading: "分享", paragraphs: ["审计报告使用随机 token，仅包含聚合健康摘要。后台路由必须登录后才能访问。"] },
        ] },
        { slug: "export-and-delete", title: "导出与删除", summary: "CSV 导出、抑制列表与数据保留预期。", minutes: 3, sections: [
          { heading: "导出", paragraphs: ["发票 CSV 导出限定在当前组织，并对电子表格公式前缀进行中和。后台查询不会跨越组织边界。"] },
          { heading: "删除", paragraphs: ["生产环境的删除与保留策略需要在上线前完成法务确认。当前本地版本将数据保存在 .pgdata 中供审核。"] },
        ] },
      ],
    },
  ],
};

export const playbooks: Record<Lang, Playbook[]> = {
  en: [
    { slug: "insufficient-funds-30-day-playbook", category: "Decline codes", title: "The 30-day playbook for insufficient_funds", summary: "A practical cadence that gives the customer room to fix the issue without letting the invoice disappear.", minutes: 7, date: "2026-10-12", sections: [
      { heading: "Do not start with a threat", paragraphs: ["Insufficient funds is often temporary. Start with a retry window and a short, neutral note. Escalate only when the aging and response pattern justify it."] },
      { heading: "The sequence", paragraphs: ["Day 0: let Stripe retry. Day 3: second retry plus a payment-link reminder. Day 7: human review. Day 14: firmer request. Day 30: final notice or call list."] },
      { heading: "Measure the right thing", paragraphs: ["Track recovery after the second retry separately from recovery after an email. Without that split, you cannot tell whether more messaging is helping or simply adding noise."] },
    ] },
    { slug: "expired-card-timing", category: "Cadence", title: "Expired cards: why Day 0 beats Day 14", summary: "Card update requests are operational, not emotional. Send them early and make the action obvious.", minutes: 5, date: "2026-10-09", sections: [
      { heading: "Remove ambiguity", paragraphs: ["The customer usually needs one link and one sentence. A long collection email makes a simple card update feel like a dispute."] },
      { heading: "Escalate only after silence", paragraphs: ["If the first two card-update requests receive no response, copy the billing contact or move the account to manual review."] },
    ] },
    { slug: "hard-declines-no-blind-retry", category: "Stripe", title: "Hard declines: when not to retry", summary: "do_not_honor and stolen_card require a new payment method, not a hopeful retry loop.", minutes: 6, date: "2026-10-05", sections: [
      { heading: "Protect the relationship", paragraphs: ["A hard decline can indicate a bank-side block. Repeated attempts create friction and may look fraudulent. Ask for a new method and document the interaction."] },
      { heading: "Approval threshold", paragraphs: ["Keep hard-decline messaging under manual approval until the team has a consistent playbook and evidence that the copy is effective."] },
    ] },
    { slug: "attribution-stripe-vs-follow-up", category: "Stripe", title: "Stripe retries vs. your follow-up", summary: "A defensible attribution model for recovery ROI.", minutes: 8, date: "2026-09-28", sections: [
      { heading: "Three states, not two", paragraphs: ["A payment may resolve by Stripe retry, by a customer action after follow-up, or by manual resolution. Keep the evidence timestamp and label the first proven cause."] },
      { heading: "Do not claim a send as revenue", paragraphs: ["An email leaving the outbox is not a recovery. Attribution should update when the invoice becomes paid, not when the message is sent."] },
    ] },
    { slug: "b2b-collection-email-red-lines", category: "Compliance", title: "Five red lines for B2B collection email", summary: "Keep urgency high and legal risk low.", minutes: 6, date: "2026-09-21", sections: [
      { heading: "Clarity beats pressure", paragraphs: ["State the invoice, amount, due date and requested action. Avoid threats, invented deadlines and public exposure."] },
      { heading: "Always provide a route out", paragraphs: ["Use a working unsubscribe route for non-transactional follow-ups, identify the sender and honor suppression immediately."] },
    ] },
    { slug: "telegram-alerts-for-large-failures", category: "Channels", title: "Telegram alerts for large failures", summary: "When internal notification is more valuable than another customer email.", minutes: 4, date: "2026-09-15", sections: [
      { heading: "Alert the team, not the customer", paragraphs: ["A high-value hard decline may need a call before another email. Send an internal alert with amount, customer, failure code and owner."] },
      { heading: "Avoid alert fatigue", paragraphs: ["Set a materiality threshold and aggregate lower-value events. A channel that fires for everything becomes invisible."] },
    ] },
  ],
  zh: [
    { slug: "insufficient-funds-30-day-playbook", category: "拒付分类", title: "insufficient_funds 的 30 天回款剧本", summary: "给客户修复问题的空间，同时避免发票被长期忽略。", minutes: 7, date: "2026-10-12", sections: [
      { heading: "不要从威胁开始", paragraphs: ["余额不足通常是暂时问题。先保留重试窗口，再发送简短中性的提醒。只有账龄和响应模式支持时才升级。"] },
      { heading: "具体节奏", paragraphs: ["Day 0 让 Stripe 重试；Day 3 第二次重试并附支付链接；Day 7 人工审核；Day 14 更明确的请求；Day 30 最终通知或进入电话清单。"] },
      { heading: "度量正确的结果", paragraphs: ["把第二次重试后的回款与邮件后的回款分开统计。否则无法判断更多消息是在帮助回款，还是只是增加噪音。"] },
    ] },
    { slug: "expired-card-timing", category: "催收节奏", title: "过期卡：为什么 Day 0 比 Day 14 更有效", summary: "更新卡片是操作问题，不需要情绪施压。尽早发送，并把动作做得足够清楚。", minutes: 5, date: "2026-10-09", sections: [
      { heading: "消除歧义", paragraphs: ["客户通常只需要一个链接和一句话。冗长的催收邮件会让简单换卡变成一场争议。"] },
      { heading: "沉默后才升级", paragraphs: ["前两次换卡请求没有响应时，再抄送账单联系人，或将账户转入人工审核。"] },
    ] },
    { slug: "hard-declines-no-blind-retry", category: "Stripe", title: "硬拒付：什么时候不该重试", summary: "do_not_honor 与 stolen_card 需要新支付方式，而不是反复重试。", minutes: 6, date: "2026-10-05", sections: [
      { heading: "保护客户关系", paragraphs: ["硬拒付可能是银行侧拦截。重复尝试会增加摩擦，还可能被视为欺诈。应请求新支付方式并记录沟通过程。"] },
      { heading: "审批阈值", paragraphs: ["在团队形成一致剧本并证明文案有效之前，硬拒付消息应继续保持人工审批。"] },
    ] },
    { slug: "attribution-stripe-vs-follow-up", category: "Stripe", title: "Stripe 自动重试与人工跟进如何正确归因", summary: "建立可解释的回款 ROI 归因模型。", minutes: 8, date: "2026-09-28", sections: [
      { heading: "三种状态，而不是两种", paragraphs: ["付款可能由 Stripe 重试、客户在跟进后的主动操作，或人工处理解决。保留证据时间，并标记第一个可证明的原因。"] },
      { heading: "不要把发送当作收入", paragraphs: ["邮件离开发件箱不等于回款。归因应在发票变为已付时更新，而不是在消息发送时更新。"] },
    ] },
    { slug: "b2b-collection-email-red-lines", category: "合规", title: "B2B 催收邮件的五条红线", summary: "保持紧迫感，同时控制法律与关系风险。", minutes: 6, date: "2026-09-21", sections: [
      { heading: "清晰胜于施压", paragraphs: ["写清发票、金额、到期日和需要客户执行的动作。避免威胁、虚构截止日期和公开曝光。"] },
      { heading: "始终保留退出路径", paragraphs: ["非交易性跟进必须提供有效退订方式，标明发送方，并立即执行抑制列表。"] },
    ] },
    { slug: "telegram-alerts-for-large-failures", category: "触达通道", title: "用 Telegram 提醒大额失败", summary: "内部提醒有时比再发一封客户邮件更有价值。", minutes: 4, date: "2026-09-15", sections: [
      { heading: "提醒团队，而不是客户", paragraphs: ["高价值硬拒付可能需要先打电话，而不是继续发邮件。内部提醒应包含金额、客户、失败码和负责人。"] },
      { heading: "避免告警疲劳", paragraphs: ["设置金额阈值并聚合低价值事件。如果所有事情都提醒，这个通道最终会被忽略。"] },
    ] },
  ],
};

export const changelog: Record<Lang, Changelog[]> = {
  en: [
    { version: "v1.2.0", date: "2026-10-20", title: "Pricing clarity, tenant isolation and recovery controls", summary: "A hardening release focused on safe multi-tenant operation and a more honest commercial experience.", sections: [
      { heading: "Reliability", paragraphs: ["Fixed organization scoping across dashboards, rules, approvals and outbox. Added demo plan recovery for existing local databases and pause-resume behavior for dunning events."] },
      { heading: "Product", paragraphs: ["Added Telegram notification targets, richer plan comparison and a public health-check flow. Live paths now handle customer-less invoices and subscription portal lookup more defensively."] },
    ] },
    { version: "v1.1.0", date: "2026-10-10", title: "Approval-first workflows and Telegram alerts", summary: "Introduced the trust-building controls that define the current recovery workflow.", sections: [
      { heading: "Approvals", paragraphs: ["Added batch approval by tone, skip and hold actions, per-category gradual delegation, and send-time pause checks."] },
      { heading: "Channels", paragraphs: ["Added internal Telegram notification infrastructure while keeping email as the customer-facing channel."] },
    ] },
    { version: "v1.0.0", date: "2026-09-26", title: "Initial local review build", summary: "The first end-to-end Stripe recovery workflow with mock and live provider boundaries.", sections: [
      { heading: "Core workflow", paragraphs: ["Stripe sync, failure classification, dunning rules, approval queue, outbox, invoice export and shareable health-check reports."] },
    ] },
  ],
  zh: [
    { version: "v1.2.0", date: "2026-10-20", title: "定价透明度、租户隔离与回款控制", summary: "一次聚焦多租户安全与商业化表达可信度的加固版本。", sections: [
      { heading: "可靠性", paragraphs: ["修复后台、规则、审批与发件箱的组织作用域；补充演示账号套餐自愈和催收事件暂停恢复。"] },
      { heading: "产品", paragraphs: ["新增 Telegram 通知目标、更完整的套餐对比和公开健康检查流程。真实路径更稳妥地处理无客户发票与订阅门户查询。"] },
    ] },
    { version: "v1.1.0", date: "2026-10-10", title: "审批优先流程与 Telegram 提醒", summary: "引入定义当前回款工作流的信任控制机制。", sections: [
      { heading: "审批", paragraphs: ["新增按语气批量审批、跳过与暂缓、分类渐进授权以及发送时暂停检查。"] },
      { heading: "通道", paragraphs: ["新增内部 Telegram 通知基础设施，同时保留邮件作为客户触达主通道。"] },
    ] },
    { version: "v1.0.0", date: "2026-09-26", title: "首个本地审核版本", summary: "首个包含 mock/live provider 边界的端到端 Stripe 回款流程。", sections: [
      { heading: "核心流程", paragraphs: ["Stripe 同步、失败分类、催收规则、审批队列、发件箱、发票导出和可分享健康检查报告。"] },
    ] },
  ],
};

export const INTERGRATIONS_COPY = {
  en: {
    badge: "Integrations",
    title: "Connect ChargeRecover to your finance stack",
    description: "Stripe is the source of truth. Email and Telegram move the work. Every additional integration is labeled with its real availability.",
    cta: "Connect Stripe",
    docs: "Read the docs",
    statusLive: "Available",
    statusMock: "Available in local mode",
    statusRoadmap: "Roadmap",
    cards: [
      { name: "Stripe", description: "Invoices, customers, payment failures, Connect OAuth and signed webhooks.", status: "Available" },
      { name: "Resend", description: "Transactional email delivery with verified domains, Reply-To and unsubscribe links.", status: "Available in local mode" },
      { name: "Telegram", description: "Internal alerts for high-value failures and approval activity.", status: "Available" },
      { name: "WhatsApp Business", description: "Customer-facing recovery messages through approved templates.", status: "Roadmap" },
      { name: "Slack", description: "Approval digest and recovery alerts for finance channels.", status: "Roadmap" },
      { name: "API", description: "Programmatic access for custom reporting and workflow integration.", status: "Roadmap" },
    ],
    securityTitle: "What every ingestion path must preserve",
    security: ["Stripe signature verification before parsing event data.", "event.id idempotency inside a transaction.", "event.account routing to the correct organization connection.", "No cross-tenant dashboard or action path."],
    codeTitle: "Webhook skeleton",
    code: "const raw = await request.text();\nconst event = stripe.webhooks.constructEvent(raw, sig, secret);\nawait withEventIdempotency(event.id, () => routeToOrg(event.account, event));",
  },
  zh: {
    badge: "集成",
    title: "把 ChargeRecover 接入你的财务工具栈",
    description: "Stripe 是数据源，邮件与 Telegram 负责推进工作。每一个新增集成都如实标注当前可用状态。",
    cta: "连接 Stripe",
    docs: "阅读文档",
    statusLive: "可用",
    statusMock: "本地模式可用",
    statusRoadmap: "路线图",
    cards: [
      { name: "Stripe", description: "发票、客户、失败付款、Connect OAuth 与签名 Webhook。", status: "可用" },
      { name: "Resend", description: "通过已验证域名发送事务邮件，支持 Reply-To 与退订链接。", status: "本地模式可用" },
      { name: "Telegram", description: "大额失败与审批活动的内部提醒。", status: "可用" },
      { name: "WhatsApp Business", description: "通过已审核模板向客户发送回款消息。", status: "路线图" },
      { name: "Slack", description: "面向财务频道的审批摘要与回款提醒。", status: "路线图" },
      { name: "API", description: "用于自定义报表与工作流集成的程序化访问。", status: "路线图" },
    ],
    securityTitle: "每条数据入口都必须满足",
    security: ["解析事件数据前验证 Stripe 签名。", "在事务内对 event.id 做幂等处理。", "通过 event.account 路由到正确组织连接。", "不存在跨租户的后台或操作路径。"],
    codeTitle: "Webhook 骨架",
    code: "const raw = await request.text();\nconst event = stripe.webhooks.constructEvent(raw, sig, secret);\nawait withEventIdempotency(event.id, () => routeToOrg(event.account, event));",
  },
} as const;
