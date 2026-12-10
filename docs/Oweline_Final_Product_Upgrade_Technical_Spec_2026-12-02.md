# Oweline 最终产品升级与技术实施规格书

> **文档版本：** 1.0\
> **基准日期：** 2026-12-02\
> **产品：** Oweline\
> **目标读者：** Codex / 开发 Agent / 产品负责人\
> **文档用途：** 作为现有 Oweline
> 项目的产品战略、架构优化、新功能开发、测试与发布的统一实施依据。\
> **执行原则：**
> 先审计现有实现，再复用已有能力；先修复正确性和生产门禁，再开发差异化功能；所有数据库变更必须向后兼容，禁止无依据的大规模重构。

------------------------------------------------------------------------

## 0. 给 Codex 的最高优先级说明

本文件不是让 Codex 从零开发一款新 SaaS，也不是让 Codex
将所有建议机械地转化为新表、新服务和新依赖。Oweline 已经拥有较完整的
Stripe、Dunning、审批、邮件发送、订阅权益和回款分析基础设施。开发的首要任务是识别哪些能力已经存在、哪些能力只完成了底层逻辑、哪些能力存在正确性问题，以及哪些能力确实缺失。

### 0.1 必须遵守的执行规则

1.  **先审计，后修改。** 第一阶段先检查整个代码库、数据库
    Schema、迁移、API
    路由、Cron、Webhook、邮件发送链路、测试和部署配置，输出实现现状矩阵。不得仅根据本文件假设某项功能不存在。
2.  **不得重复造轮子。** 复用现有
    `invoices`、`paymentFailures`、`dunningRules`、`dunningEvents`、`emailOutbox`、`emailDeliveries`、`stripeEvents`、`automationAuthorizations`、`callOutcomes`、`weekly-digest`
    等基础设施。
3.  **不得破坏现有商业逻辑。**
    不得擅自修改套餐权益、价格、试用规则、订阅状态机、Stripe
    只读权限、邮件审批授权、自动发送授权或现有数据保留规则。
4.  **不扩大 Stripe 权限。** 默认继续使用 OAuth read-only 或客户自有
    Restricted API Key。任何写权限、扣款、退款、订阅修改、Customer
    Portal Session 创建等能力都不在本次默认范围内。
5.  **不允许 AI 直接执行资金操作。** AI
    只能解释、分类、摘要和生成建议；所有状态变更、客户沟通、自动发送必须经过确定性规则、权限校验和既有审批机制。
6.  **不允许将时间相关性包装成因果归因。**
    邮件发送后付款，不等于邮件导致付款。所有报告必须区分已观察事实、时间关联和经实验验证的增量效果。
7.  **不允许绕过邮件供应商政策。**
    供应商未书面确认允许该具体发送场景之前，不得通过环境变量、脚本或数据库状态强行打开生产发送。
8.  **不得引入不必要的新基础设施。** 不得为了实现任务队列而默认引入
    Redis、BullMQ、Temporal、Trigger.dev 或 Kafka；优先使用现有
    PostgreSQL、Drizzle、Outbox、Cron 和幂等机制。
9.  **数据库迁移必须可回滚、可兼容。** 采用 additive
    migration；先增加字段/表，再迁移数据，再切换读取，最后才考虑移除旧字段。不得直接在生产数据库执行未经审查的破坏性操作。
10. **每个阶段必须通过测试。** 完成一个阶段后，运行
    lint、typecheck、unit tests、integration tests、Playwright
    E2E、build，并提供测试结果。关键门禁失败时不得进入下一阶段。
11. **禁止虚构完成状态。** 代码已实现、测试通过、Sandbox
    验证、生产环境验证、供应商书面批准，是五种不同状态，必须分开记录。
12. **所有新功能必须有 Feature Flag / Kill Switch。**
    新功能默认可以在内部或指定 Design Partner
    范围内启用，确认稳定后再扩大。

### 0.2 Codex 第一阶段应提交的审计报告

Codex 在开始修改代码之前，必须先输出：

-   当前架构图和主要数据流。
-   六项最终功能的现有实现覆盖情况。
-   现有代码中发现的高风险问题。
-   需要新增的数据库表和字段清单。
-   需要修改的 API、UI、Cron、Webhook 和邮件模板清单。
-   现有测试覆盖缺口。
-   分阶段实施计划、回滚方案和风险。
-   需要人工提供或确认的外部条件，例如邮件供应商政策、生产环境凭据、Stripe
    Sandbox 账户。

------------------------------------------------------------------------

# 1. 最终战略决策

## 1.1 Oweline 的最终生态位

**Oweline 应定位为：面向精简 B2B 团队的 Stripe-native Receivables
Exception Management Platform（Stripe 原生应收账款异常处理平台）。**

它不是 Stripe 的替代品，不是通用会计软件，不是完整 ERP，也不应该与成熟
Dunning 平台在"谁能发送更多催收邮件"这一层面进行同质化竞争。

Oweline 应当处在 Stripe 原生 Billing / Invoicing
能力与企业日常财务运营之间，负责处理 Stripe
已经识别、但仍然需要企业人员判断、沟通、跟进、核对和记录的异常账款。

建议的产品承诺：

> **Every failed or overdue receivable has a clear next step, an owner,
> and an auditable outcome.**

中文含义：每一笔失败或逾期账款，都有明确的下一步、负责人和可追溯的处理结果。

## 1.2 为什么不继续做通用 Failed Payment Recovery

Stripe Billing 已经提供 Smart Retries、Recovery
Analytics、失败付款邮件、自动化和 Automatic Card Updates。Stripe 的
Smart Retries 会根据其网络数据决定重试时机；Stripe 也明确说明，对于部分
Hard Decline、缺少支付方式等情况，不会简单地继续执行扣款重试。

因此，以下能力不应成为 Oweline 的主要差异化方向：

-   自研 Smart Retry 算法。
-   简单的 Failed Payment Email。
-   只展示失败金额的 Dashboard。
-   固定时间间隔的基础 Dunning。
-   与 Stripe 原生分析重复的基础恢复率图表。

Oweline 应专注于 Stripe 原生恢复流程之外的异常运营：

-   失败后需要客户更新支付方式或完成身份验证。
-   Stripe 自动重试之后仍然未解决的账款。
-   B2B 发票逾期、客户承诺付款、客户提出争议。
-   客户通过银行转账等外部方式付款，需要核对。
-   财务人员需要人工审批、分配任务、追踪下一步。
-   企业需要知道哪些付款与 Oweline 跟进存在时间关联，哪些付款只是 Stripe
    或其他渠道自然完成。

## 1.3 首要目标客户 ICP

### 主攻客户

优先服务：

-   使用 Stripe Billing / Stripe Invoicing 的 B2B SaaS。
-   AI SaaS、API 服务、开发者工具、专业软件服务商。
-   Founder-led 或小型 Finance / Operations 团队。
-   没有专职 AR / Collections
    团队，但已经存在持续的失败续费、逾期发票和人工跟进工作。
-   需要在 Stripe
    现有功能之上增加案件管理、跟进审批、回款证据和工作流可见性。

典型决策者：

-   Founder / CEO。
-   Head of Operations。
-   Finance Manager。
-   Billing / Revenue Operations 负责人。

### 次要验证客户

可以访谈和小规模验证：

-   使用 Stripe Invoicing 的营销代理机构。
-   技术咨询、开发外包和其他 B2B 服务商。
-   有固定月度 Retainer 或项目发票的企业。

但在主攻市场尚未验证之前，不应将 Oweline
扩展成面向所有自由职业者、普通消费者电商和所有小企业的通用账款管理工具。

### 明确不做

本阶段不做：

-   通用 CRM。
-   完整会计系统。
-   ERP。
-   通用合同管理。
-   消费者信用评分。
-   法律诉讼或债务催收代理。
-   自动扣款、退款和修改订阅。
-   多支付平台大规模扩张。
-   Stripe Connect Marketplace 的复杂多方结算。

## 1.4 核心竞争策略

Oweline 的差异化由四个部分构成：

1.  **Exception-first：** 不是重复显示 Stripe
    数据，而是发现需要人工处理的异常。
2.  **Human-in-the-loop：** 对客户关系敏感的操作默认审批优先。
3.  **Case continuity：**
    一笔账款从失败、客户回复、承诺付款、争议、外部付款到最终核对，保留完整上下文。
4.  **Evidence-based attribution：** 记录回款与 Stripe 原生尝试、Oweline
    跟进和人工跟进之间的证据关系，不夸大产品效果。

------------------------------------------------------------------------

# 2. 当前代码库审计基线

> 本节来自 2026-12-02 对当前 GitHub 仓库可读取文件的检查。当前仓库解析为
> `stellanzhu-opt/Oweline`，`package.json` 的 package name 为
> `charget`。Codex
> 必须再次以实际工作目录中的代码、分支和迁移为准，不得假设该快照之后没有变化。

## 2.1 当前技术栈

从当前 `package.json` 读取到的主要技术栈：

  -----------------------------------------------------------------------
  层                      当前实现                决策
  ----------------------- ----------------------- -----------------------
  Web Framework           Next.js 15.5.28         保留

  UI                      React 19.1.0            保留

  Language                TypeScript 5            保留

  Styling                 Tailwind CSS 4          保留

  Database ORM            Drizzle ORM 0.45.4      保留

  Production DB Driver    `postgres` 3.4.9        保留

  Local / Test DB         PGlite 0.5.10           保留，核实实际用途

  Payment Integration     Stripe Node SDK 23.x    保留，检查 API Version
                                                  固定策略

  Email                   Resend                  保留抽象层，重新审核
                          6.33.0、Nodemailer      Provider Policy
                          10.3.1                  

  OAuth                   Google Auth Library     保留
                          11.3.2、NextAuth 5 beta 

  Webhook Signing         Svix 2.8.0              保留

  Validation              Zod 4.6.7               保留

  Date Handling           date-fns 4.4.0          保留

  Charts                  Recharts 3.10.1         保留

  Unit Tests              Vitest 5                保留

  E2E                     Playwright 1.64.1       保留
  -----------------------------------------------------------------------

不要为了本次功能开发迁移到 Prisma、Supabase、NestJS 或其他新框架。

## 2.2 已有业务基础设施

以下内容已经在代码中出现，必须优先复用：

  ------------------------------------------------------------------------------------------------------------------------------
  现有模块 / 文件                         已有能力                                              本次处理
  --------------------------------------- ----------------------------------------------------- --------------------------------
  `src/db/schema.ts`                      orgs、Stripe                                          保留并增量扩展
                                          Connections、customers、invoices、paymentFailures     

  `src/db/schema.ts`                      dunningRules、dunningEvents、approval 状态            保留

  `src/db/schema.ts`                      `promisedPaymentDate`、`disputeOpen`                  复用，不重复创建同义字段

  `src/db/schema.ts`                      `callOutcomes`                                        复用并考虑迁移到统一事件时间线

  `src/db/schema.ts`                      `stripeEvents`，包含 eventId                          复用并核查实际 Webhook Handler
                                          唯一约束、处理时间和错误记录                          

  `src/db/schema.ts`                      `emailOutbox`、邮件发送记录、邮箱连接和 BYO-ESP 结构  复用

  `src/db/schema.ts`                      `automationAuthorizations`                            保留不可绕过的自动发送授权

  `src/db/schema.ts`                      `recoveryDigestEnabled`、`recoveryDigestLastSentAt`   复用

  `src/lib/dunning/engine.ts`             Dunning 规则、审批、暂停、发送频率限制、自动发送授权  保留并增强

  `src/lib/stripe/classify.ts`            四类支付失败分类                                      修复分类逻辑

  `src/lib/stripe/live.ts`                Stripe OAuth / BYO Restricted Key 连接和 Invoice 同步 保留并核查同步边界

  `src/lib/stripe/terminal-invoice.ts`    终态发票处理和当前回款归因                            必须升级归因逻辑

  `src/lib/email/send.ts`                 Outbox、发送幂等、抑制名单、发送预算、身份检查        保留

  `src/lib/email/provider-policy.ts`      Provider Policy 状态和 90 天审核有效期                保留并增加具体用途审批

  `src/lib/email/transport-router.ts`     Managed ESP、Gmail、Graph、SMTP 等发送路由            保留

  `src/lib/reports/weekly-digest.ts`      账龄统计、每周恢复摘要                                升级，不重建

  `src/app/api/cron/dunning/route.ts`     每小时 Dunning、Weekly Digest、外发                   保留并扩展必要任务
                                          Webhook、发送域名维护                                 

  `src/app/api/cron/reconcile/route.ts`   每日 Stripe Reconciliation                            保留并核查 BYO 连接覆盖

  `src/lib/plans/gating.ts`               Starter / Growth / Scale 权益和账款量限制             暂不改变定价结构

  `src/lib/ops-switches.ts`               Business Sending Kill Switch、Checkout Kill Switch    必须保留
  ------------------------------------------------------------------------------------------------------------------------------

## 2.3 已发现的高优先级问题

### 问题 A：未知 Stripe Decline Code 被默认归类为 Soft

当前 `src/lib/stripe/classify.ts` 的 `classifyDecline()`
对未识别代码默认返回 `soft`。

风险：

-   未知错误可能被错误地解释为可以等待重试。
-   系统可能生成不准确的客户 CTA。
-   用户可能误以为 Stripe 一定会自动重试。
-   新增 Stripe Advice Code 或支付方式类型时，旧分类器可能静默误判。

**最终要求：**

-   增加 `unknown` 或 `manual_review_required` 分类。
-   未知错误默认进入人工审查，不允许自动发送强确定性建议。
-   分离
    `decline_code`、`code`、`advice_code`、`network_advice_code`，不得将不同字段混为一谈。
-   根据 `next_payment_attempt`、`attempt_count`、PaymentIntent 状态和
    Stripe 官方文档综合判断。
-   修正代码中 `card_lost` 与 Stripe 文档常见 `lost_card`
    命名不一致的问题。
-   对 `authentication_required`
    识别为客户需要完成额外身份验证，而不是普通软失败。
-   所有映射必须有单元测试和未知代码测试。

### 问题 B：当前回款归因存在因果夸大风险

当前 `src/lib/stripe/terminal-invoice.ts` 的逻辑会检查付款前 14
天内是否存在已发送的 Dunning Email：

-   存在邮件：`our_flow`
-   不存在邮件：`stripe_auto`

这只能说明某个时间窗口内是否观察到 Oweline
邮件，不足以证明付款由该邮件导致。

**最终要求：**

-   不再把 `our_flow` 当成"Oweline 造成的回款"。
-   改为证据型归因类别。
-   历史数据必须标记为 Legacy / Heuristic。
-   新旧报表在切换期间必须说明口径差异。
-   任何市场宣传不得直接将所有邮件后付款金额称为 Incremental Recovered
    Revenue。

### 问题 C：BYO Restricted Key 同步覆盖需要验证

当前 `src/app/api/cron/reconcile/route.ts` 查询活动连接时使用了
`stripeAccountId IS NOT NULL`，而 `src/lib/stripe/live.ts` 对 BYO
Restricted Key 的连接处理不需要使用 `Stripe-Account` Header。

必须核查：

-   BYO Key 连接是否始终填充 `stripeAccountId`。
-   `isUsableActiveConnection()` 是否会错误排除某些 BYO Key 连接。
-   每一种连接类型是否都能触发定时同步。
-   断开连接、密钥轮换和账户变化时是否正确失效。

**不要直接删除过滤条件。** 应先确认数据约定，再编写覆盖 OAuth 和 BYO Key
的集成测试。

### 问题 D：Resend 生产发送政策存在高风险

Oweline 当前有
`emailProviderAccounts.policyStatus`、`merchantMailApproval()`
和生产发送 Kill Switch。

但是 Resend 的可检索 2026-10-13
政策版本出现了第三方债务催收邮件限制，而可打开的较早政策版本未显示该条款。两份政策快照存在版本差异。

**最终要求：**

-   不得仅因为数据库中 `policyStatus = approved`
    就认为某种业务内容获准发送。
-   不得用多个 Resend 账号规避政策。
-   必须向 Resend 获取关于"软件平台代表商户发送商业应收账款提醒 /
    付款提醒"的书面确认。
-   在没有明确许可时，保持 Managed Resend Customer Sending 关闭。
-   优先评估客户自有 Gmail / Microsoft 邮箱发送、客户自有 ESP 和 Amazon
    SES Tenant Management。
-   所有备用 Provider
    同样需要用途和政策审查，不能假设换供应商就自动合规。

### 问题 E：邮件模板中的行为承诺需要更严谨

当前模板对 `soft` 类别可能使用 "Retry your payment"，`final`
语气包含暂停工作和内部升级等措辞。

最终要求：

-   如果 Stripe 已安排
    `next_payment_attempt`，不应无条件要求客户手动重复付款。
-   不得让邮件承诺商户尚未配置或合同未约定的暂停服务、违约金、法律升级等后果。
-   模板应支持商户明确配置的商业政策。
-   根据实际失败原因选择 CTA。
-   所有模板修改必须更新版本和审批快照，避免已授权自动发送的内容被静默扩大。

## 2.4 Codex 必须进一步核实的事项

-   实际 Stripe Webhook 路由位置、签名验证和事件处理方式。
-   `stripeEvents`
    是否用于真正的入站事件去重，而不是只用于其他内部事件。
-   `emailDeliveries` 与 `emailOutbox` 的状态映射是否一致。
-   生产环境实际使用的 PostgreSQL 版本和连接池策略。
-   Vercel Cron 的执行频率、超时和失败监控。
-   所有 API 是否在数据库查询层强制执行 orgId / connectionId 租户隔离。
-   当前 Demo 数据是否可能进入生产环境。
-   当前产品是否已经有完整的 Action Queue UI，还是仅有 Dunning Approval
    Queue。
-   当前 `weekly-digest.ts` 的归因报表是否使用旧 `our_flow` 逻辑。
-   生产环境 `BUSINESS_SEND_ENABLED`、Provider Policy
    和邮件供应商审批的实际状态。

------------------------------------------------------------------------

# 3. 最终六项功能总览

  -----------------------------------------------------------------------------------------------------------------------------------------
  编号   功能             主要痛点                                     当前基础                       最终工作性质                 优先级
  ------ ---------------- -------------------------------------------- ------------------------------ ---------------------------- --------
  F1     Unified          用户不知道每笔账款下一步做什么               invoices + dunningEvents +     整合与产品化                 P0
         Receivables                                                   approvals                                                   
         Action Center                                                                                                             

  F2     Promise-to-Pay & 承诺付款、争议和人工跟进容易丢失             promisedPaymentDate +          新增案件事件与任务工作流     P0
         Dispute Case                                                  disputeOpen + callOutcomes                                  
         Management                                                                                                                

  F3     Customer         客户收到提醒后仍然不知道如何完成付款         hostedUrl + Stripe Hosted      新增链接治理和客户行动入口   P1
         Recovery Link                                                 Invoice Page                                                
         Hub                                                                                                                       

  F4     Recovery         无法区分 Stripe 原生恢复和 Oweline 跟进关联  paymentFailures.resolution +   升级数据模型和归因逻辑       P0/P1
         Attribution                                                   emailDeliveries                                             
         Ledger 2.0                                                                                                                

  F5     Rule-first       用户不理解失败原因，也不知道应采取什么行动   classifyDecline + Stripe       新增诊断和 AI 辅助层         P1
         Recovery Copilot                                              payment context                                             

  F6     Proactive        用户只有发生问题后才打开产品                 weekly-digest +                新增主动预警与健康监控       P2
         Receivables                                                   notificationChannels                                        
         Health                                                                                                                    
  -----------------------------------------------------------------------------------------------------------------------------------------

六项能力不是六套独立微服务。建议在当前 Next.js + PostgreSQL + Drizzle
架构中以模块化方式实现。

------------------------------------------------------------------------

# 4. F1 --- Unified Receivables Action Center

## 4.1 产品目标

把 Oweline
从"展示账款数据和审批邮件"升级为"每天指导财务人员处理账款"的工作台。

用户登录后首先看到：

-   今天需要处理的账款。
-   正在等待 Stripe 自动重试的账款。
-   等待客户更新支付方式的账款。
-   客户承诺付款但尚未完成的账款。
-   处于争议或暂停状态的账款。
-   已付款但尚待核对的账款。
-   已解决的账款。

核心问题不是展示更多 KPI，而是让用户快速回答：

1.  哪些账款需要我现在处理？
2.  为什么需要处理？
3.  应该采取什么行动？
4.  是否需要联系客户？
5.  谁负责？
6.  处理之后发生了什么？

## 4.2 核心页面结构

### A. Receivables Overview

建议显示：

-   Outstanding Balance。
-   Needs Attention。
-   Overdue 30+ Days。
-   Recovered / Resolved This Period。
-   Pending Promises。
-   Open Customer Disputes。
-   Stripe Sync Health。

金额必须按币种分别展示，不得将 USD、EUR、GBP 等金额直接相加。

### B. Action Queue

建议状态分组：

  Queue                   含义
  ----------------------- --------------------------------------
  Needs Attention         需要人工处理
  Waiting on Stripe       已有明确的 Stripe 下一次尝试安排
  Waiting on Customer     需要客户更新支付方式、完成验证或回复
  Promise Due             客户承诺付款日期已到或即将到
  Disputed / On Hold      客户争议或 Stripe Dispute，暂停催收
  Reconciliation Needed   已报告外部付款，等待核对
  Resolved                已付款、作废或核销

每一行至少显示：

-   Customer。
-   Invoice Reference。
-   Amount Remaining。
-   Currency。
-   Due Date / Days Overdue。
-   Failure Category。
-   Current Case State。
-   Next Action。
-   Assigned Owner。
-   Last Activity。
-   Stripe Sync Status。

### C. Invoice / Receivable Detail Drawer

点击某一笔账款后显示：

-   Stripe 原始账款状态。
-   金额、币种、到期时间。
-   最近一次失败原因。
-   `attempt_count`。
-   `next_payment_attempt`。
-   客户基本信息。
-   Dunning Timeline。
-   Promise-to-Pay 记录。
-   Customer Dispute 记录。
-   外部付款报告。
-   Email Delivery Timeline。
-   完整 Activity Timeline。

## 4.3 Next Action 规则

Next Action 必须由确定性规则产生，不允许仅由 LLM 决定。

  ---------------------------------------------------------------------
  账款条件                           Next Action
  ---------------------------------- ----------------------------------
  有未来 `next_payment_attempt`      Wait for Stripe Retry
  且无客户行动要求                   

  Expired Card                       Request Payment Method Update

  Authentication Required            Request Customer Authentication

  缺少支付方式                       Request Payment Method

  Promise Date 在未来                Wait Until Promise Date

  Promise Date 已过且未付款          Follow Up on Broken Promise

  客户争议未解决                     Hold Collection / Resolve Dispute

  Stripe Charge Dispute Open         Stop Dunning / Manual Review

  Invoice Paid                       Resolve Case

  Invoice Void / Uncollectible       Close or Review Case

  External Payment Reported          Reconcile External Payment

  Unknown Failure Code               Manual Review
  ---------------------------------------------------------------------

## 4.4 Priority 设计

初期使用可解释的规则，不开发预测模型。

优先级因素：

1.  实际 Stripe Charge Dispute 或客户争议。
2.  已过期的 Promise-to-Pay。
3.  需要客户立即采取行动的失败类型。
4.  账款逾期天数。
5.  金额区间。
6.  是否已经有负责人。
7.  距离上一次跟进的时间。

不要将不同币种金额直接比较。不同币种必须分别排序或使用经过明确 FX
处理的换算金额。

每条高优先级账款必须展示优先原因，例如：

-   "Promise date passed 3 days ago."
-   "Payment action required."
-   "Invoice overdue 31 days."
-   "No owner assigned."

## 4.5 数据实现

第一阶段尽量使用现有表生成 Read Model，不急于建立重复的 Receivables
主表。

可先从以下表组合查询：

-   `invoices`
-   `customers`
-   `paymentFailures`
-   `dunningEvents`
-   `dunningRules`
-   `callOutcomes`
-   `emailDeliveries`
-   `stripeConnections`

只有当查询性能或复杂状态明显需要时，才考虑增加 `receivable_tasks`。

## 4.6 API 建议

路由命名必须先遵循现有项目习惯，以下是逻辑接口，不要求照搬：

-   `GET /api/receivables/action-queue`
-   `GET /api/receivables/:invoiceId`
-   `GET /api/receivables/:invoiceId/activity`
-   `POST /api/receivables/:invoiceId/assign`
-   `POST /api/receivables/:invoiceId/snooze`
-   `POST /api/receivables/:invoiceId/mark-reviewed`

所有接口必须校验：

-   当前用户身份。
-   orgId。
-   invoiceId 与 Stripe connection 的归属。
-   当前套餐权益。
-   记录是否已经处于终态。

## 4.7 验收标准

-   用户能在一个页面看到所有需要人工处理的账款。
-   每笔账款的 Next Action 有明确原因。
-   已付款、作废、核销的账款不会继续出现在待催收队列。
-   已有 Promise 或 Dispute 的账款不会错误地进入正常催收。
-   不同币种金额不会被错误汇总。
-   多租户之间不能读取其他组织的客户或发票。
-   Action Queue 的状态来自数据库事实，不依赖前端临时状态。

------------------------------------------------------------------------

# 5. F2 --- Promise-to-Pay & Dispute Case Management

## 5.1 产品目标

这是 Oweline 最重要的 B2B 差异化方向之一。

B2B 账款处理不只是支付失败。真实运营中经常发生：

-   客户说下周付款。
-   客户要求重新发送发票。
-   客户要求修改 PO / Billing Contact。
-   客户认为金额不正确。
-   客户通过银行转账付款。
-   客户承诺付款但最终没有付款。
-   财务人员忘记再次跟进。

当前 `invoices.promisedPaymentDate`、`invoices.disputeOpen` 和
`callOutcomes`
已经提供基础能力。本功能不是重新创建这三个字段，而是将它们升级为完整的
Case Workflow。

## 5.2 必须区分两种 Dispute

这是数据建模中非常重要的规则。

### Stripe Payment Dispute

指银行卡或支付渠道层面的争议，例如 Stripe Charge Dispute。

它来自 Stripe 事件或支付数据。

处理原则：

-   立即停止常规催收。
-   不应再发送普通付款失败提醒。
-   显示 Stripe Dispute 状态。
-   引导商户在 Stripe Dashboard 中处理。
-   不得把它与客户对发票金额提出的普通商业争议混为一谈。

### Customer Invoice Dispute

指客户提出：

-   金额不对。
-   服务没有交付。
-   发票需要修订。
-   PO 不正确。
-   合同条款不一致。
-   需要内部审批。

这是 Oweline 自己的商业案件状态，不应直接写入 Stripe 的 `disputeOpen`
字段。

建议使用独立的本地事件类型：

-   `customer_dispute_opened`
-   `customer_dispute_updated`
-   `customer_dispute_resolved`

## 5.3 Promise-to-Pay 工作流

建议支持：

  字段             说明
  ---------------- ------------------------------------
  Promise Date     客户承诺付款日期
  Promise Amount   客户承诺支付的金额
  Promise Source   Email / Phone / Meeting / Manual
  Promise Note     沟通内容摘要
  Recorded By      记录人
  Created At       记录时间
  Follow-up Date   下次跟进时间
  Status           Active / Kept / Broken / Cancelled

业务逻辑：

1.  财务人员记录客户承诺付款。
2.  Oweline 将案件状态变为 `promise_pending`。
3.  暂停当前发票的常规 Dunning。
4.  创建一个内部 Follow-up Task。
5.  Promise Date 到达前，根据用户设置发出内部提醒。
6.  到期后重新同步 Stripe 状态。
7.  如果已经付款，关闭案件。
8.  如果仍然未付款，将 Promise 标记为 Broken，并重新生成待跟进任务。
9.  任何状态变更都保留历史记录。

禁止仅因为本地 Promise Date 到期就自动断定客户违约。必须先检查 Stripe
账款是否已经付款或被核销。

## 5.4 External Payment Workflow

这是 B2B 用户非常值得拥有的功能。

场景：客户通过银行转账或其他 Stripe 之外的方式付款。

建议状态：

-   `not_reported`
-   `reported`
-   `pending_reconciliation`
-   `verified`
-   `rejected`

记录内容：

-   Reported Amount。
-   Currency。
-   Payment Date。
-   Payment Method。
-   Bank Reference / Transaction Reference。
-   Supporting Note。
-   Supporting Document（如果现有文件存储体系允许）。
-   Recorded By。
-   Verification Status。

**关键限制：**

Oweline 默认是 Stripe Read-only。用户在 Oweline
中点击"已通过银行转账付款"，不得直接将 Stripe Invoice 状态修改为 Paid。

正确做法：

-   本地标记 `external_payment_reported`。
-   账款进入 Reconciliation Needed。
-   提示商户在 Stripe 中完成相应核销，或者由商户确认外部付款证据。
-   等待 Stripe 同步到 `paid` / `paid_out_of_band` 等真实状态。
-   最后关闭本地案件。

## 5.5 统一案件时间线

新增建议表：`receivable_case_events`。

建议字段：

  字段             类型 / 说明
  ---------------- -----------------------------------------
  id               UUID
  orgId            租户 ID
  connectionId     Stripe Connection
  invoiceId        本地 Invoice ID
  eventType        事件类型
  source           stripe / user / system / email / import
  actorType        user / system / customer / provider
  actorId          可空
  occurredAt       业务发生时间
  payload          JSONB，保存必要的结构化事件数据
  idempotencyKey   防止重复写入
  createdAt        记录入库时间

事件类型至少包括：

-   `promise_created`
-   `promise_updated`
-   `promise_kept`
-   `promise_broken`
-   `customer_dispute_opened`
-   `customer_dispute_resolved`
-   `external_payment_reported`
-   `external_payment_verified`
-   `external_payment_rejected`
-   `manual_followup_logged`
-   `customer_contact_updated`
-   `note_added`
-   `case_assigned`
-   `task_created`
-   `task_completed`
-   `case_paused`
-   `case_resumed`
-   `case_resolved`

所有事件必须 Append-only。不要通过覆盖旧记录来伪造历史。

## 5.6 任务表

如果当前项目没有能够满足任务分配和到期提醒的现有结构，新增
`receivable_tasks`。

字段建议：

-   id
-   orgId
-   connectionId
-   invoiceId
-   taskType
-   status
-   priority
-   title
-   description
-   assignedTo
-   dueAt
-   snoozedUntil
-   createdFromEventId
-   idempotencyKey
-   completedAt
-   createdAt
-   updatedAt

任务状态：

-   `open`
-   `in_progress`
-   `snoozed`
-   `completed`
-   `cancelled`

必须建立：

-   `(orgId, status, dueAt)` 索引。
-   invoiceId + idempotencyKey 的防重复机制。
-   组织范围的权限校验。

## 5.7 自动化安全要求

-   Promise Pending 时必须暂停对应 Dunning。
-   Customer Invoice Dispute 未解决时必须暂停普通催收。
-   Stripe Charge Dispute Open 时必须停止普通催收。
-   外部付款只被报告但未核实时，不得自动关闭案件。
-   用户手动关闭案件时记录原因。
-   不允许 AI 自动判断客户是否存在法律违约。

## 5.8 验收标准

-   Promise 的创建、更新、取消、履行和逾期均有历史记录。
-   Promise 到期后系统会先检查 Stripe 真实付款状态。
-   客户争议和 Stripe Charge Dispute 分开处理。
-   External Payment 不会直接篡改 Stripe 付款事实。
-   暂停状态可以阻止已排队但尚未发送的邮件。
-   并发 Cron、重复事件和重复点击不会创建重复任务。

------------------------------------------------------------------------

# 6. F3 --- Customer Recovery Link Hub

## 6.1 产品目标

客户收到付款提醒之后，必须能清楚地知道如何解决问题。

但 Oweline 不应自行处理银行卡数据或重建 Stripe Payment UI。

**本功能的原则：复用 Stripe
托管的支付和客户管理页面，不开发新的支付处理系统。**

## 6.2 两种核心场景

### A. 一次性发票 / 逾期发票

直接使用 Stripe Invoice 对象中的 `hosted_invoice_url`。

它可以让客户：

-   查看发票详情。
-   查看金额和状态。
-   选择商户启用的支付方式。
-   完成付款。
-   下载发票 PDF 和收据。

Oweline 已有 `invoices.hostedUrl` 字段，应优先复用。

### B. 订阅付款失败

Stripe Customer Portal 可以支持客户更新支付方式、查看发票和管理订阅。

但必须注意：

**创建个性化 Billing Portal Session 是一个服务端 API 操作，不能假设当前
Read-only Restricted Key 可以执行。**

因此本次不能默认让 Oweline 使用只读 Key 创建 Portal Session。

初期采用：

1.  如果当前失败发票有有效的 Hosted Invoice Page，优先使用该链接。
2.  如果商户已启用 Stripe Customer Portal
    的公开登录入口，允许商户配置并验证该入口 URL。
3.  如果商户有自己的网站 Billing / Payment Settings 页面，允许商户配置该
    URL。
4.  如果没有可靠链接，使用明确的联系 Billing Team CTA。
5.  不得伪造 Customer Portal URL。

未来如果确实需要按客户创建 Portal
Session，必须另立权限评估项目，明确说明新增权限、风险、商户授权和产品价值，不纳入当前
Read-only 默认方案。

## 6.3 Recovery Link Registry

建议将链接分成：

  -----------------------------------------------------------------------
  类型                    数据来源                是否允许
  ----------------------- ----------------------- -----------------------
  Stripe Hosted Invoice   Stripe Invoice          允许
  Page                    `hosted_invoice_url`    

  Merchant Portal URL     商户主动配置并验证      允许

  Merchant Billing URL    商户主动配置并验证      允许

  Oweline 自建银行卡表单  自建支付采集            禁止

  未验证的任意客户 URL    用户输入但未验证        禁止
  -----------------------------------------------------------------------

## 6.4 链接有效性

Stripe Hosted Invoice Page 的 URL 具有有效期规则：

-   有 Due Date 的发票通常在 Due Date 后 30 天到期。
-   没有 Due Date 时按 Finalization 时间计算。
-   最长有效窗口不超过 120 天。

因此：

-   不得将 hosted_invoice_url 当作永久链接。
-   发送前检查本地发票状态和 URL。
-   如果发现链接过期或状态不确定，重新从 Stripe 获取 Invoice 对象。
-   对已 Paid / Void / Uncollectible 的发票不再生成正常催收 CTA。
-   不得通过拼接 URL 或猜测 URL 形式构造 Stripe 支付链接。

## 6.5 可选的 Oweline Redirect Wrapper

只有在确实需要点击统计、链接撤销或统一品牌时才增加。

如果实现：

-   使用随机 token，不使用 invoiceId 作为公开凭据。
-   数据库只保存 token hash。
-   token 必须绑定 orgId、invoiceId、linkType。
-   必须设置过期时间。
-   必须限制允许跳转的 Host。
-   不允许用户控制任意 redirect URL。
-   不在 URL 中放客户邮箱、金额和其他 PII。
-   不得把 Redirect Click 直接认定为付款意图或付款成功。

## 6.6 验收标准

-   真实 Stripe 发票链接可用。
-   过期链接不会继续发送。
-   非 Stripe URL 不会被错误地当成 Stripe 支付链接。
-   只读 Key 下不会调用写权限 API。
-   客户点击链接不等于 Recovery 成功。
-   链接错误不会导致邮件发送到无效支付页面。

------------------------------------------------------------------------

# 7. F4 --- Recovery Attribution Ledger 2.0

## 7.1 产品目标

这是 Oweline 最值得长期积累的数据资产之一。

客户不应该只看到"Recovered \$X"，而应该看到：

-   Stripe 自动重试之后是否成功付款。
-   是否发生过 Oweline 跟进。
-   是否发生过人工电话或邮件跟进。
-   是否通过外部付款方式完成。
-   是否存在部分付款。
-   当前归因证据是否充分。

## 7.2 归因类别

建议采用以下类别：

  -----------------------------------------------------------------------------
  Attribution Class                               含义
  ----------------------------------------------- -----------------------------
  `stripe_collected_without_oweline_touchpoint`   观察到 Stripe
                                                  收款，付款前没有记录到
                                                  Oweline 跟进

  `oweline_followup_associated`                   付款前观察到 Oweline
                                                  跟进，存在时间关联

  `manual_followup_logged`                        有明确的人工跟进记录

  `external_payment_reported`                     客户或商户报告外部付款

  `external_payment_verified`                     外部付款已核实

  `unattributed`                                  证据不足

  `partial_recovery`                              只追回部分金额
  -----------------------------------------------------------------------------

不要将 `oweline_followup_associated` 称为 `caused_by_oweline`。

## 7.3 证据等级

建议：

  Confidence   证据
  ------------ --------------------------------------------------------
  High         Stripe 付款对象与 Invoice 明确关联，且有完整事件时间线
  Medium       存在明确的 Oweline 发送或人工操作记录，随后付款
  Low          仅有时间窗口关联，缺少完整支付或发送证据
  Unknown      数据缺失、事件乱序或来源不明

即使是 High，也只能表示事件关联证据充分，不等于经过因果实验验证。

## 7.4 必须处理部分付款

不能只使用 invoice.amountDue 作为最终恢复金额。

必须考虑：

-   amountPaid。
-   amountRemaining。
-   invoicePayments。
-   多次付款。
-   部分付款。
-   外部付款。
-   Credit Note。
-   Overpaid。
-   Paid Out of Band。

所有金额使用 Stripe 的最小货币单位存储整数，保留 currency。

不同币种分别统计。除非有明确汇率来源和汇率时间戳，否则禁止跨币种加总。

## 7.5 建议增加的归因记录

建议新增
`recovery_attributions`，但必须先审计当前是否已有等价的支付事件表。

字段建议：

-   id
-   orgId
-   connectionId
-   invoiceId
-   stripePaymentId
-   stripeInvoicePaymentId
-   amountCents
-   currency
-   paidAt
-   attributionClass
-   confidence
-   evidenceJson
-   attributionWindowDays
-   ruleVersion
-   createdAt

约束：

-   一个 Stripe Payment 对象不能重复入账。
-   一个 Invoice 允许存在多个部分付款归因记录。
-   事件重复投递不能产生重复恢复金额。
-   归因规则变更时保留旧规则版本。
-   历史归因必须可追溯。

## 7.6 归因算法

建议先建立 Evidence Ledger，再由确定性函数计算归因。

输入：

-   Stripe Invoice。
-   Invoice Payment / PaymentIntent / Charge。
-   `invoice.payment_failed`。
-   `invoice.payment_succeeded`。
-   `invoice.paid`。
-   `invoice.updated`。
-   Email Delivery Accepted / Delivered。
-   Manual Follow-up Event。
-   Promise-to-Pay Event。
-   External Payment Event。

处理步骤：

1.  确认 Invoice 的租户和连接归属。
2.  确认付款对象 ID。
3.  记录金额、币种、时间和付款状态。
4.  读取付款之前的 Oweline 跟进事件。
5.  读取人工跟进事件。
6.  根据明确证据生成 Attribution Class。
7.  保存计算依据和规则版本。
8.  允许用户在 UI 中查看为什么得到该结果。

## 7.7 实验性因果验证

只有客户量和事件量足够时，才考虑 Holdout Group。

基本方法：

-   在符合条件的账款中随机分配处理组和对照组。
-   处理组接受 Oweline 某种额外跟进。
-   对照组保持商户现有流程。
-   按同样的时间窗口观察付款结果。
-   比较增量回款率、金额和人工工作量。

必须保证：

-   不影响客户的基本账款权利。
-   不阻止 Stripe 原生必要通知。
-   不对高风险、法律争议或客户明确要求联系的案件做不合理实验。
-   样本量不足时只展示描述性结果。

## 7.8 现有代码升级要求

`src/lib/stripe/terminal-invoice.ts` 中现有 14
天邮件时间窗口归因逻辑必须逐步替换。

迁移方案：

1.  新旧归因并行计算。
2.  新记录保存新的 Attribution Class 和 Evidence。
3.  旧 `our_flow` 数据标记为 `legacy_heuristic`。
4.  Weekly Digest 不再直接把 `our_flow` 当作增量回款。
5.  新旧报表分别展示口径。
6.  验证新算法之后再移除旧统计逻辑。

------------------------------------------------------------------------

# 8. F5 --- Rule-first Recovery Copilot

## 8.1 产品目标

Oweline 的 AI 不应是一个孤立的聊天机器人，而应当嵌入账款处理流程。

核心价值：

-   解释支付失败原因。
-   识别客户需要采取的动作。
-   总结客户的账款历史。
-   建议下一步处理方式。
-   生成邮件草稿。
-   总结本周异常模式。

## 8.2 Rule-first 架构

推荐结构：

``` text
Stripe Invoice / Payment Context
              |
              v
Deterministic Classification
              |
              v
Policy & Safety Rules
              |
              v
Structured Recovery Diagnosis
              |
              +--------------------+
              |                    |
              v                    v
        UI Explanation       Optional LLM
                                   |
                                   v
                         Explanation / Draft
                                   |
                                   v
                         Zod Schema Validation
                                   |
                                   v
                           Human Review
```

确定性规则是事实来源。LLM 不能覆盖 Stripe
状态、支付失败字段和系统安全策略。

## 8.3 诊断输入

至少使用：

-   decline_code。
-   PaymentIntent last_payment_error。
-   advice_code / network_advice_code（存在时）。
-   invoice status。
-   amount_remaining。
-   currency。
-   attempt_count。
-   next_payment_attempt。
-   collection_method。
-   payment method 类型。
-   是否有 Stripe Charge Dispute。
-   当前 Promise / Customer Dispute 状态。
-   最近一次 Oweline 跟进。
-   邮件发送状态。

不得将完整 Restricted API Key、OAuth Token、Webhook Secret
或其他秘密发送给 LLM。

## 8.4 结构化输出

建议输出 JSON Schema：

``` json
{
  "failure_category": "expired | soft | hard | action_required | invoice_unpaid | unknown",
  "problem_summary": "string",
  "evidence": [
    {
      "field": "string",
      "value": "string",
      "meaning": "string"
    }
  ],
  "recommended_action": "wait_for_scheduled_retry | request_payment_method_update | request_authentication | send_invoice_link | create_followup_task | hold_for_dispute | manual_review | no_action",
  "urgency": "low | normal | high",
  "customer_action_required": true,
  "confidence": "high | medium | low",
  "explanation": "string"
}
```

字段必须经过 Zod 校验。模型输出不符合 Schema 时，回退到确定性结果。

## 8.5 Stripe Failure 分类原则

以 Stripe 官方 API 和当前 API Version
为准。以下是产品层处理原则，不是对所有银行返回值的绝对承诺：

  -------------------------------------------------------------------------
  类型                             建议处理
  -------------------------------- ----------------------------------------
  `insufficient_funds`             优先读取 Stripe
                                   下一次重试安排；不要擅自增加重试

  `expired_card`                   请求客户更新支付方式

  `authentication_required`        请求客户完成身份验证

  `no_payment_method`              请求客户添加有效支付方式

  `incorrect_number`               请求客户检查或更新支付方式

  `lost_card` / `stolen_card`      停止普通重试建议，转入更新支付方式 /
                                   人工处理

  `transaction_not_allowed`        根据 Advice Code 和 Stripe
                                   结果进行人工审查

  `do_not_honor`                   不要仅凭该值就认定永久失败或可无限重试

  Unknown                          Manual Review
  -------------------------------------------------------------------------

必须使用 Stripe 当前的真实字段和官方分类，不能只根据旧版硬编码列表判断。

## 8.6 AI 邮件生成

允许 AI：

-   根据已核实的发票事实生成草稿。
-   调整友好、正式、简洁的语气。
-   总结此前沟通。
-   提供不同版本供人工选择。

禁止 AI：

-   虚构付款日期。
-   虚构合同条款。
-   虚构逾期罚款。
-   威胁法律诉讼。
-   擅自声称已经收到款项。
-   自主发送最终催收邮件。
-   根据客户个人特征做不透明的风险判断。

## 8.7 AI 数据保护

默认采取数据最小化：

-   优先传递失败代码、金额区间、账龄、重试状态等必要信息。
-   除非必要，不传递客户姓名和邮箱。
-   不传递银行卡数据。
-   不传递 Stripe 密钥。
-   需要传递客户沟通内容时，先确认合同、隐私政策和数据处理协议允许。
-   记录 Model、Prompt Version、输出 Schema Version。
-   AI 服务不可用时产品仍然必须可用。

## 8.8 技术栈建议

当前项目已有 TypeScript、Zod、Drizzle 和 Stripe SDK。

初期不需要引入独立 Agent Framework。

建议：

-   Deterministic Rules：现有 TypeScript。
-   Validation：现有 Zod。
-   AI Provider：抽象成 `RecoveryCopilotProvider`。
-   LLM：通过单一服务端接口调用，避免 UI 直接访问模型。
-   Logging：保存必要的模型版本、耗时和错误，不保存不必要的原始 PII。
-   Testing：使用固定输入和结构化输出测试。

只有在确定需要多模型切换、Streaming 和复杂 Tool Calling 时，才评估
Vercel AI SDK 等额外依赖。

------------------------------------------------------------------------

# 9. F6 --- Proactive Receivables Health

## 9.1 产品目标

让用户不必等到账款失败或逾期后才打开 Oweline。

现有项目已经有：

-   `recoveryDigestEnabled`
-   `recoveryDigestLastSentAt`
-   `src/lib/reports/weekly-digest.ts`
-   每小时 Cron 中的 `runWeeklyDigests()`

所以本功能是升级现有系统，不是重新创建 Weekly Digest。

## 9.2 主动监控类型

### A. Promise Alerts

-   Promise Date 明天到期。
-   Promise Date 今天到期。
-   Promise 已过期但账款仍未付款。

### B. Receivable Aging Alerts

建议使用可配置账龄：

-   1--7 days overdue。
-   8--14 days overdue。
-   15--30 days overdue。
-   31--60 days overdue。
-   60+ days overdue。

不同业务可能使用不同阈值，不应把这些数字当作所有行业的统一标准。

### C. Payment Exception Alerts

-   Authentication Required。
-   Payment Method Missing。
-   Expired Card。
-   Unknown Decline Code。
-   Stripe Scheduled Retry 已经过期但状态未更新。
-   同一客户连续出现多个失败账款。

### D. Operational Health Alerts

-   Stripe 同步失败。
-   Stripe 数据长时间未更新。
-   Webhook 长时间未处理。
-   邮件发送失败。
-   Provider Policy 过期。
-   Sending Identity 被撤销。
-   待审批事项堆积。

## 9.3 通知渠道

优先复用现有 `notificationChannels` 和 `notifyOrg()`。

内部通知：

-   In-app。
-   Email。
-   Telegram。
-   Slack（按当前套餐权限）。

不要默认把这些内部预警发送给客户。

## 9.4 防重复通知

每条通知需要：

-   Deduplication Key。
-   Last Sent At。
-   Cooldown。
-   Org Timezone。
-   用户通知偏好。
-   失败重试上限。

同一笔账款状态没有变化时，不应每天重复发送同一条高优先级提醒。

## 9.5 先规则，后预测

本阶段不做 ML 信用风险评分。

只使用可以解释的规则：

-   账龄。
-   金额区间。
-   失败类型。
-   重试状态。
-   Promise 状态。
-   最近一次跟进。
-   是否已经被分配负责人。

只有未来拥有足够可靠的历史数据，才考虑预测性模型。

------------------------------------------------------------------------

# 10. 统一技术架构

## 10.1 架构原则

建议继续保持当前的模块化单体架构：

``` text
Next.js App
   |
   +-- Dashboard / Action Center
   |
   +-- Receivables Case API
   |
   +-- Recovery Copilot
   |
   +-- Stripe Integration Layer
   |
   +-- Dunning / Approval Engine
   |
   +-- Email Transport Layer
   |
   +-- Notification Layer
   |
   +-- Reporting / Attribution
   |
   v
PostgreSQL + Drizzle ORM
   |
   +-- Existing Tables
   +-- Receivable Case Events
   +-- Receivable Tasks
   +-- Recovery Attribution Ledger
   |
   v
Existing Cron / Outbox / Webhook Processing
```

不要将六项功能拆成六个微服务。

## 10.2 推荐数据模型

优先复用现有表。建议新增的表以最小数量为原则。

### `receivable_case_events`

用于案件时间线和不可变操作记录。

建议字段：

-   `id`
-   `org_id`
-   `connection_id`
-   `invoice_id`
-   `event_type`
-   `source`
-   `actor_type`
-   `actor_id`
-   `occurred_at`
-   `payload`
-   `idempotency_key`
-   `created_at`

### `receivable_tasks`

用于待办和跟进安排。

建议字段：

-   `id`
-   `org_id`
-   `connection_id`
-   `invoice_id`
-   `task_type`
-   `status`
-   `priority`
-   `title`
-   `description`
-   `assigned_to`
-   `due_at`
-   `snoozed_until`
-   `created_from_event_id`
-   `idempotency_key`
-   `completed_at`
-   `created_at`
-   `updated_at`

### `recovery_attributions`

用于每笔付款的证据型归因。

建议字段：

-   `id`
-   `org_id`
-   `connection_id`
-   `invoice_id`
-   `stripe_payment_id`
-   `stripe_invoice_payment_id`
-   `amount_cents`
-   `currency`
-   `paid_at`
-   `attribution_class`
-   `confidence`
-   `evidence_json`
-   `attribution_window_days`
-   `rule_version`
-   `created_at`

### 不要立即新增的表

以下内容应先检查现有实现：

-   `payment_attempts`
-   `email_delivery_events`
-   `invoice_activity`
-   `recovery_diagnoses`
-   `customer_risk_scores`
-   `customer_portals`

如果现有表已经能够表达同样事实，不应重复创建。

## 10.3 多租户隔离

每一个新表必须明确租户归属。

要求：

-   orgId 必须在服务端从当前会话和连接关系推导。
-   不允许信任前端传入的 orgId。
-   每次查询都验证 invoiceId 与 connectionId 的关系。
-   新表优先使用组合外键或其他数据库约束保护租户归属。
-   不得通过全局 Stripe Invoice ID 查询后直接返回客户信息。
-   后台 Cron 也必须在组织边界内执行。

## 10.4 Stripe Webhook 正确性

必须检查：

1.  使用 Stripe 官方 SDK 验证签名。
2.  保留原始 Request Body。
3.  验证 `Stripe-Signature`。
4.  使用 Stripe Event ID 去重。
5.  快速返回 2xx。
6.  将复杂处理放入持久化任务或现有处理队列。
7.  处理重复事件。
8.  处理乱序事件。
9.  失败时记录错误和重试状态。
10. 定期通过 Stripe API Reconciliation 修正本地状态。

Stripe 官方说明 Webhook 可能重复投递，Live Mode
失败事件可能在最多三天内自动重试。因此不能把"Webhook
只会发送一次"作为系统假设。

需要重点关注：

-   `invoice.payment_failed`
-   `invoice.payment_succeeded`
-   `invoice.payment_action_required`
-   `invoice.paid`
-   `invoice.updated`
-   `charge.dispute.created`
-   `charge.dispute.closed`

实际事件列表应根据 Oweline 使用的 Stripe API Version 和资源模型确认。

## 10.5 API Version 管理

-   固定当前 Stripe SDK 和 API Version。
-   不得因为 Codex 看到最新文档就擅自升级 API Version。
-   升级时检查 Invoice、Invoice Payment、PaymentIntent、Subscription 和
    Webhook Event 的结构变化。
-   Sandbox 完整通过后再考虑生产升级。
-   对历史数据同步进行回归测试。

## 10.6 任务调度

当前已有：

-   每小时 Dunning Cron。
-   每日 Stripe Reconciliation Cron。
-   Weekly Digest。
-   Email Outbox。
-   幂等和发送锁。

因此：

**本次不需要默认增加 BullMQ、Redis、Temporal 或 Trigger.dev。**

建议先使用：

-   PostgreSQL 持久化状态。
-   `due_at` / `next_attempt_at`。
-   当前 Cron。
-   原子条件更新。
-   Idempotency Key。
-   Retry Count。
-   Exponential Backoff。
-   任务超时与 Lease。

只有当现有 Cron
在吞吐、可靠性或长任务执行方面出现可测量瓶颈时，再评估独立任务平台。

------------------------------------------------------------------------

# 11. 邮件发送基础设施与供应商策略

## 11.1 为什么邮件发送是产品核心门禁

Oweline 的客户付款提醒需要代表商户与其客户沟通。

这意味着：

-   发件人身份必须可信。
-   邮件必须使用商户认可的发送方式。
-   供应商政策必须允许实际发送内容。
-   Bounce / Complaint 必须可追踪。
-   每个租户的发送信誉必须隔离。
-   用户必须能够暂停和撤销发送授权。

## 11.2 Provider 策略

  ---------------------------------------------------------------------------------------------------------------
  Provider      当前建议                             原因
  ------------- ------------------------------------ ------------------------------------------------------------
  Resend        暂停生产客户催收发送，直至书面确认   最新可检索政策版本存在第三方催收限制
  Managed ESP                                        

  Customer      可作为客户自有邮箱发送候选           已有 Gmail API 基础，需完成 OAuth / API Policy 审核
  Gmail                                              

  Customer      可作为客户自有邮箱发送候选           Microsoft Graph 支持 delegated `Mail.Send`
  Microsoft 365                                      

  Customer SMTP 仅在安全、验证和套餐允许时使用       需处理凭据保护、身份验证和发送信誉

  Customer      保留现有架构，按供应商逐一审核       客户自有账号和域名，仍需遵守供应商政策
  BYO-ESP                                            

  Amazon SES    值得评估的平台级发送候选             Tenant Management 支持 ISV 多客户隔离

  Postmark      值得联系确认                         官方提供代表客户发送邮件的技术方案，但不等于已批准催收内容
  ---------------------------------------------------------------------------------------------------------------

## 11.3 Amazon SES 评估

Amazon SES Tenant Management 可以为不同客户隔离：

-   Email Identities。
-   Configuration Sets。
-   Templates。
-   Reputation Metrics。
-   Tenant-level Suppression Lists。

这很适合多租户 SaaS。

建议先进行供应商政策确认和小规模 Sandbox
评估，不要直接迁移现有邮件发送系统。

## 11.4 客户自有邮箱

现有项目已经有：

-   `mailboxConnections`
-   `mailboxCredentials`
-   `sendGmailMessage()`
-   `sendGraphMessage()`

可以继续复用。

Microsoft Graph 的 delegated `Mail.Send`
可以代表已授权用户发送邮件；Gmail API 提供 `messages.send`。

但必须完成：

-   OAuth Consent。
-   最小权限。
-   Token 加密和轮换。
-   Revocation。
-   发送频率限制。
-   Sent Items 行为验证。
-   Provider Policy 审查。

现有代码声明
`readReplies: false`，因此不能假装系统能够自动读取客户回复。

## 11.5 第一阶段的安全降级方案

如果平台级发送供应商暂时无法获得许可：

-   提供完整邮件草稿。
-   用户人工审批。
-   使用客户自有邮箱发送。
-   或者复制内容到客户自己的邮件客户端发送。
-   只有在实际发送动作被确认后，才记录 `manual_sent`。
-   不得把"复制成功"标记为"邮件已发送"。

## 11.6 邮件发送状态

必须区分：

-   `draft`
-   `pending_approval`
-   `approved`
-   `queued`
-   `sending`
-   `accepted`
-   `delivered`
-   `bounced`
-   `complained`
-   `failed`
-   `unknown`
-   `cancelled`

Provider 接受发送请求不等于邮件已进入收件箱。

`unknown` 状态不得自动重复发送，否则可能造成重复催收。

## 11.7 合规要求

-   商户必须授权 Oweline 代表其执行客户沟通。
-   邮件发件人和 Reply-To 必须真实、已验证。
-   不得伪造客户企业身份。
-   不得发送威胁、欺骗或虚假法律后果。
-   必须支持退订、Suppression 和客户停止联系要求。
-   付款提醒与营销邮件分离。
-   记录发送人、审批人、模板版本、收件人和发送时间。
-   根据适用司法辖区评估 CAN-SPAM、GDPR / UK
    GDPR、当地隐私和商业沟通规则。
-   CAN-SPAM 对 Transactional / Relationship Message 与 Commercial
    Message 有不同规则，不能简单认为所有客户关系邮件都自动豁免。

------------------------------------------------------------------------

# 12. 成熟开源项目与可借鉴技术

本节不是要求将这些项目全部安装到
Oweline。目标是选择最适合的架构模式、交互模式和工程实现方法。

  -----------------------------------------------------------------------------------------------------------------
  项目          技术 / 许可证      值得研究的部分                            是否建议引入
  ------------- ------------------ ----------------------------------------- --------------------------------------
  Invoice Ninja Laravel / React /  Invoice Lifecycle、Client Portal、Payment 研究 UX 和业务流程；不要直接复制源码
                Elastic License    Reminders、客户自助入口                   

  ERPNext       Python / Frappe /  AR、账龄、Payment Terms、Accounting       研究数据和财务流程；不要直接复制代码
                GPL-3.0            Ledger                                    

  Novu          TypeScript / MIT   通知工作流、Digest、Preferences、In-app   暂不引入，已有通知系统
                Core，Enterprise   Inbox                                     
                部分商业许可                                                 

  BullMQ        Node.js / Redis /  延迟任务、重试、优先级、去重              暂不引入，先复用 PostgreSQL + Cron
                MIT                                                          

  Trigger.dev   TypeScript /       Durable Tasks、Retries、Human-in-the-loop 研究设计模式，当前不增加部署复杂度
                Apache-2.0                                                   

  React Email   React / TypeScript 响应式邮件模板、跨邮箱兼容                可选，若现有 HTML 模板维护成本高再引入
                / MIT                                                        

  PostHog       MIT Core，部分     Funnel、Retention、Feature Flags、Session 可以使用托管服务或评估自托管，先做好
                Enterprise         Replay                                    PII 数据过滤
                目录另有许可                                                 
  -----------------------------------------------------------------------------------------------------------------

## 12.1 Invoice Ninja

项目：

https://github.com/invoiceninja/invoiceninja

重点研究：

-   Invoice Status。
-   Reminder Scheduling。
-   Client Portal。
-   客户支付页面。
-   客户资料与发票关系。
-   付款历史。
-   账款核对。
-   Reminder 模板。

注意：当前主仓库 README 声明使用 Elastic License，属于
Source-available，并非可以随意复制到商业 SaaS 的宽松 MIT 项目。

建议只借鉴产品流程和交互思想，不复制其代码、模板或专有实现。

## 12.2 ERPNext

项目：

https://github.com/frappe/erpnext

重点研究：

-   Accounts Receivable。
-   Payment Terms。
-   Aging Report。
-   Payment Reconciliation。
-   Customer Ledger。
-   Dispute / Credit Note 处理思路。

ERPNext 使用 GPL-3.0。Oweline 是商业闭源 SaaS，不应直接复制其 GPL
代码到自己的产品中。可以学习数据概念和流程设计。

## 12.3 Novu

项目：

https://github.com/novuhq/novu

重点研究：

-   Notification Workflow。
-   Digest。
-   Channel Preferences。
-   In-app Notification。
-   通知状态和事件。

Novu 的核心部分采用 MIT，但 Enterprise 目录存在商业许可限制。

当前 Oweline 已经有 `notifyOrg()`、`notificationChannels` 和 Weekly
Digest，因此没有必要立刻引入完整 Novu。

## 12.4 BullMQ

项目：

https://github.com/taskforcesh/bullmq

许可证：MIT。

重点研究：

-   Job Idempotency。
-   Delayed Jobs。
-   Retries。
-   Rate Limiting。
-   Job Priorities。
-   Worker Lease。

当前 Oweline 的 PostgreSQL Dunning Events 和 Cron
已经具备一定持久化能力。不要仅为了实现定时提醒而增加 Redis 运维负担。

## 12.5 Trigger.dev

项目：

https://github.com/triggerdotdev/trigger.dev

许可证：Apache-2.0。

重点研究：

-   Durable Workflow。
-   Retry。
-   Human-in-the-loop。
-   Long-running Task。
-   Observability。

如果未来 Recovery Copilot
需要执行长时间的数据分析、等待审批和恢复执行，可以重新评估。

## 12.6 React Email

项目：

https://github.com/resend/react-email

许可证：MIT。

适合：

-   构建响应式 HTML 邮件。
-   使用 React / TypeScript 管理模板。
-   兼容 Gmail、Outlook 等邮件客户端。

如果决定引入：

-   不要直接替换所有旧模板。
-   保留模板版本。
-   更新模板 Hash。
-   重新验证 Auto-send Authorization Snapshot。
-   确保纯文本版本也可用。

## 12.7 PostHog

项目：

https://github.com/PostHog/posthog

核心代码目录采用 MIT；Enterprise 目录另有许可。

建议先考虑使用 PostHog Cloud 或继续扩展现有自建 Analytics。

必须避免把以下内容直接发送给第三方 Analytics：

-   Stripe API Key。
-   客户邮箱。
-   客户姓名。
-   发票 PDF。
-   完整发票 ID。
-   支付凭据。
-   客户沟通正文。

------------------------------------------------------------------------

# 13. 产品体验和 Onboarding 优化

## 13.1 新用户路径

建议统一为：

``` text
Website
  |
  v
Explore Demo
  |
  v
Create Account
  |
  v
Connect Stripe Read-only
  |
  v
Initial Sync
  |
  v
Receivables Health Check
  |
  v
First Actionable Case
  |
  v
Review / Approve First Action
  |
  v
Measure Outcome
  |
  v
Paid Subscription
```

## 13.2 Demo Mode

Demo Mode 必须使用虚拟数据。

允许用户体验：

-   Action Center。
-   Invoice Detail。
-   Payment Failure Diagnosis。
-   Promise-to-Pay。
-   Dispute Workflow。
-   Recovery Attribution。
-   Weekly Health Report。

必须在 UI 中清楚标注 Sample Data。

Demo 数据不能进入真实 Stripe 连接或真实邮件发送流程。

## 13.3 First Value Moment

用户首次连接 Stripe 后，应优先看到：

-   有多少 Open / Overdue Invoices。
-   有多少 Failed Payment。
-   有多少账款需要客户行动。
-   有多少账款已经等待 Stripe Retry。
-   有多少账款处于 Promise / Dispute 状态。
-   哪些数据因为权限不足而无法确认。

不要在没有发现真实可处理账款时强行制造价值。

## 13.4 Onboarding Checklist

-   [ ] Stripe 已连接。
-   [ ] 首次数据同步完成。
-   [ ] 数据时间范围已说明。
-   [ ] 至少识别一笔真实异常账款，或明确显示当前没有异常。
-   [ ] 邮件发送身份已验证。
-   [ ] 用户了解审批规则。
-   [ ] 用户知道如何暂停发送。
-   [ ] 用户知道如何断开 Stripe。
-   [ ] 用户知道数据删除方式。

## 13.5 Trial 机制

当前代码中已经有：

-   14-day trial。
-   No credit card required。
-   Trial 期间 Growth-level access。
-   到期后 Read-only。

暂时不要直接修改试用期或付费机制。

先测量：

-   Signup 到 Stripe Connected。
-   Stripe Connected 到 Initial Sync。
-   Initial Sync 到 First Actionable Case。
-   First Actionable Case 到 First Approved Action。
-   Trial 到 Paid。
-   Paid 到 Day 30 Retention。

如果发现大量用户在连接 Stripe
前耗尽试用期，再测试延迟启动试用计时的方案。不能在没有数据时直接修改订阅状态机。

------------------------------------------------------------------------

# 14. 定价和套餐策略

当前代码中的套餐结构：

-   Starter：月均 Invoiced Volume Cap 约 \$40,000。
-   Growth：月均 Invoiced Volume Cap 约 \$200,000。
-   Scale：销售驱动。
-   Trial：14 天，Growth-level access。

代码注释明确指出 Invoice Volume Cap 仍属于待验证的假设。

因此本次不建议立即更改价格和计费方式。

## 14.1 套餐原则

核心安全能力不应被付费墙阻挡：

-   暂停错误发送。
-   Stripe 状态同步。
-   基础账款查看。
-   Dispute Hold。
-   数据删除和断开连接。
-   基本回款证据。

更高套餐可以限制：

-   月均账款量。
-   Stripe 连接数。
-   高级客户路由。
-   自定义规则数量。
-   高级报告。
-   多用户协作。
-   外部 Webhook。
-   自定义发送域名。
-   多客户 / 多工作区管理。

## 14.2 不建议的计费方式

不要以追回金额百分比作为主要订阅模式。

原因：

-   归因存在争议。
-   客户可能认为款项本来就会到账。
-   收入波动较大。
-   不利于简单理解订阅价值。

继续采用固定订阅费 + 合理的账款量限制更适合当前阶段。

------------------------------------------------------------------------

# 15. Product Analytics 与商业验证

## 15.1 北极星指标

建议使用：

**Monthly Receivables Cases Resolved per Active Workspace**

辅助统计：

-   Resolved Receivables Amount。
-   Promise Kept Rate。
-   Broken Promise Follow-up Completion。
-   Median Time to First Action。
-   Action Queue Resolution Time。
-   Customer Follow-up Time Saved（需要可靠测量）。
-   Stripe-native Recovery Observed。
-   Oweline Follow-up Associated Payments。
-   External Payments Verified。

不要将所有付款总额作为 Oweline 的北极星指标。

## 15.2 必须埋点的产品事件

  Event                         说明
  ----------------------------- --------------------------
  `signup_completed`            注册
  `demo_viewed`                 体验 Demo
  `stripe_connected`            Stripe 连接成功
  `initial_sync_completed`      首次同步完成
  `health_check_completed`      健康检查完成
  `actionable_case_found`       找到真实可处理账款
  `action_queue_opened`         打开工作台
  `case_viewed`                 查看账款详情
  `promise_recorded`            记录付款承诺
  `customer_dispute_opened`     创建客户争议
  `task_created`                创建跟进任务
  `recovery_link_opened`        打开恢复链接
  `recommendation_viewed`       查看处理建议
  `followup_approved`           审批跟进
  `followup_sent`               邮件发送被 Provider 接受
  `followup_delivered`          收到送达事件
  `external_payment_reported`   报告外部付款
  `receivable_resolved`         账款完成解决
  `trial_started`               开始试用
  `subscription_started`        付费
  `subscription_cancelled`      取消订阅

事件属性只能使用必要的产品数据，不得发送不必要的客户 PII 或 Stripe
敏感数据。

## 15.3 增长漏斗

``` text
Website Visitor
      |
      v
Demo Viewed
      |
      v
Signup
      |
      v
Stripe Connected
      |
      v
Initial Sync Completed
      |
      v
Actionable Case Found
      |
      v
First Action Completed
      |
      v
Trial Converted
      |
      v
Retained at Day 30
```

## 15.4 Customer Discovery

开发过程中同步进行真实客户访谈。

至少访谈两类用户：

A. B2B SaaS Founder / Finance / Ops。

B. 使用 Stripe Invoicing 的 B2B 服务商。

访谈时不要问"你是否会使用这个产品"，而应要求对方演示最近 3--5
笔失败或逾期账款的实际处理过程。

需要确认：

-   每月失败 / 逾期账款数量。
-   账款金额和币种。
-   Stripe 原生重试实际解决多少。
-   仍需人工处理多少。
-   每周花费多少时间。
-   目前使用什么工具。
-   最痛苦的工作步骤。
-   是否愿意接入真实 Stripe 数据。
-   是否愿意为具体工作流付费。

建议实验目标：

-   10--15 次真实访谈。
-   5 家符合 ICP 的 Design Partners。
-   3 家愿意按正式价格付费。
-   2 家在 30 天后仍持续使用。

这些是产品验证门槛，不是行业转化率承诺。

------------------------------------------------------------------------

# 16. 90 天实施路线图

## Phase 0 --- Audit & Production Safety

目标：先确保现有产品真实可靠。

任务：

-   [ ] 完整审计现有代码库。
-   [ ] 修复 Unknown Decline Code 默认 Soft 的问题。
-   [ ] 修正 Stripe Decline Code 映射。
-   [ ] 审计 Stripe Webhook 签名、去重、乱序和重试。
-   [ ] 核查 BYO Restricted Key 同步覆盖。
-   [ ] 审计现有回款归因的 14 天时间窗口逻辑。
-   [ ] 核实 Resend 生产发送政策。
-   [ ] 确认可用的客户自有邮件发送方式。
-   [ ] 验证 Outbox、发送幂等和 Unknown 状态。
-   [ ] 验证多租户数据隔离。
-   [ ] 建立当前生产状态基线。

**阶段门禁：**
不得在生产发送政策不明确、账款状态同步不可靠或回款归因明显错误时继续扩大自动发送。

## Phase 1 --- F1 + F2

目标：让用户能够在一个地方处理真实账款。

-   [ ] Receivables Action Center。
-   [ ] Next Action Rules。
-   [ ] Unified Invoice Detail Timeline。
-   [ ] Promise-to-Pay 完整工作流。
-   [ ] Customer Invoice Dispute Workflow。
-   [ ] External Payment Report / Reconciliation。
-   [ ] Task Assignment。
-   [ ] Snooze / Resume。
-   [ ] 相关 E2E 测试。

**阶段门禁：** Promise、Dispute 和 External Payment
不得导致错误催收或错误关闭账款。

## Phase 2 --- F3

目标：缩短从提醒到实际付款的路径。

-   [ ] Hosted Invoice Page Link。
-   [ ] Merchant Portal URL Configuration。
-   [ ] Recovery CTA。
-   [ ] Link Expiration Check。
-   [ ] URL Host Validation。
-   [ ] Link Click Analytics（如果有业务价值）。
-   [ ] 不支持 Portal Session 创建时的安全降级提示。

**阶段门禁：** Read-only Stripe Key 不得执行任何未经授权的写操作。

## Phase 3 --- F4

目标：建立可信回款归因。

-   [ ] 新增或复用 Payment Evidence Ledger。
-   [ ] Recovery Attribution 数据模型。
-   [ ] 多次付款和部分付款。
-   [ ] Stripe-native / Oweline-associated / Manual / External /
    Unattributed 分类。
-   [ ] Legacy Heuristic 迁移。
-   [ ] Weekly Digest 更新。
-   [ ] 归因解释界面。
-   [ ] 报表口径回归测试。

**阶段门禁：** 不得将时间相关性显示为经验证的增量回款。

## Phase 4 --- F5

目标：建立 Rule-first Recovery Copilot。

-   [ ] 确定性诊断规则。
-   [ ] Stripe 状态与失败原因解释。
-   [ ] Next Best Action。
-   [ ] Customer Context Summary。
-   [ ] Email Draft Generation。
-   [ ] Zod Output Validation。
-   [ ] AI 数据最小化。
-   [ ] 人工审批。
-   [ ] 模型不可用时回退。
-   [ ] Prompt / Model Version 记录。

**阶段门禁：** AI 不得执行扣款、修改支付方式、关闭争议或绕过审批发送。

## Phase 5 --- F6

目标：提高用户持续使用率。

-   [ ] Promise Alerts。
-   [ ] Broken Promise Alerts。
-   [ ] Aging Alerts。
-   [ ] Payment Exception Alerts。
-   [ ] Stripe Sync Health Alerts。
-   [ ] Email Delivery Health Alerts。
-   [ ] Notification Preferences。
-   [ ] Timezone。
-   [ ] Deduplication / Cooldown。
-   [ ] Weekly Digest 升级。

**阶段门禁：** 不得产生重复、无意义或频率过高的通知。

## Phase 6 --- Commercial Validation

目标：验证新产品定位是否真正带来付费和留存。

-   [ ] 真实客户试用。
-   [ ] 访谈和工作流观察。
-   [ ] 定价实验。
-   [ ] Onboarding Funnel。
-   [ ] Day 30 Retention。
-   [ ] 取消订阅原因。
-   [ ] Design Partner 案例。
-   [ ] 决定是否扩展到其他细分市场。

------------------------------------------------------------------------

# 17. 测试矩阵

## 17.1 Stripe 状态测试

至少覆盖：

-   Invoice Open。
-   Invoice Paid。
-   Invoice Void。
-   Invoice Uncollectible。
-   Payment Failed。
-   Payment Action Required。
-   Hard Decline。
-   Soft Decline。
-   Expired Card。
-   Missing Payment Method。
-   Unknown Decline Code。
-   Stripe Dispute Open。
-   Stripe Dispute Closed。
-   Partial Payment。
-   Paid Out of Band。

## 17.2 Case Workflow 测试

-   Promise 创建。
-   Promise 修改。
-   Promise 取消。
-   Promise 到期但已付款。
-   Promise 到期且未付款。
-   客户争议开启。
-   客户争议关闭。
-   外部付款报告。
-   外部付款核实。
-   外部付款被拒绝。
-   账款已关闭但重复事件到达。
-   并发修改同一案件。

## 17.3 Email 测试

-   Provider Policy Pending。
-   Provider Policy Approved。
-   Provider Policy Expired。
-   Sender Identity Changed。
-   Recipient Suppressed。
-   Duplicate Idempotency Key。
-   Provider Accepted。
-   Provider Rejected。
-   Provider Result Unknown。
-   Delivery Webhook。
-   Bounce。
-   Complaint。
-   Retry。
-   Manual Send Confirmation。

## 17.4 Attribution 测试

-   Stripe 付款且无 Oweline 跟进。
-   Oweline 邮件后付款。
-   人工电话后付款。
-   部分付款。
-   外部付款。
-   多次付款。
-   多个邮件发送事件。
-   邮件发送时间晚于付款。
-   Webhook 乱序。
-   Webhook 重复。
-   历史 Legacy 归因。

## 17.5 Multi-tenant 测试

必须验证：

-   Tenant A 不能读取 Tenant B 的 Invoice。
-   Tenant A 不能创建 Tenant B 的 Task。
-   Tenant A 不能读取 Tenant B 的 Email Delivery。
-   Tenant A 不能修改 Tenant B 的 Promise。
-   Cron 处理一个 org 时不能污染其他 org。
-   同一 Stripe Invoice 不会错误关联到其他 Connection。

------------------------------------------------------------------------

# 18. 关键风险与决策记录

  ----------------------------------------------------------------------
  风险                     影响                   处理
  ------------------------ ---------------------- ----------------------
  Resend                   生产邮件发送被暂停     供应商书面确认 /
  不允许当前发送场景                              客户自有 ESP

  Stripe Webhook           错误状态和重复回款     Event ID 去重 +
  重复或乱序                                      Reconciliation

  Unknown Decline 被误判   错误建议和催收         Unknown 分类 +
                                                  人工审查

  Promise / Dispute        伤害客户关系           统一 Case State +
  未正确暂停                                      发送前二次校验

  归因夸大                 用户不信任 ROI         Evidence-based
                                                  Attribution

  多币种汇总错误           财务报表失真           按币种分别汇总

  Stripe Read-only         某些自助操作不可用     Hosted Link / Merchant
  权限不足                                        Portal URL

  AI 输出错误              错误催收或商业承诺     Rule-first + Zod +
                                                  Human Approval

  引入过多开源基础设施     维护成本上升           优先复用现有技术栈

  功能过多但没有付费需求   开发成本浪费           Design Partner
                                                  和阶段门禁
  ----------------------------------------------------------------------

------------------------------------------------------------------------

# 19. 最终验收标准

Oweline 完成这轮升级后，必须满足以下条件：

## 产品层

-   用户可以通过一个 Action Center 处理失败和逾期账款。
-   Promise-to-Pay 和 Dispute 有完整历史。
-   外部付款不会污染 Stripe 原始状态。
-   客户可以通过可靠的 Stripe Hosted Page 完成付款。
-   每笔回款有明确的证据型归因。
-   AI 能解释和建议，但不会越权操作。
-   系统可以提前提醒即将需要处理的账款。

## 技术层

-   继续使用现有 Next.js + TypeScript + Drizzle + PostgreSQL 架构。
-   无不必要的新基础设施。
-   数据库迁移向后兼容。
-   Stripe Webhook 签名、去重、乱序处理可靠。
-   Outbox 和邮件发送幂等可靠。
-   多租户隔离测试通过。
-   未知支付失败默认安全。
-   所有新功能有单元测试、集成测试和 E2E 测试。

## 商业层

-   目标用户能够在首次连接后看到真实账款问题。
-   用户能够完成至少一项实际账款处理。
-   产品能够清楚证明其工作流价值。
-   试用转付费和 Day 30 Retention 有真实数据。
-   至少有真实客户愿意按正式价格付费。
-   不宣传未经验证的恢复率和增量回款数字。

------------------------------------------------------------------------

# 20. Codex 最终执行指令

将本文件作为 Oweline 当前版本的产品和技术升级基准。

请严格按照以下顺序执行：

### 第一轮：全项目审计

1.  检查当前分支和工作区状态。
2.  阅读 `package.json`、所有 Schema、Migration、API
    Route、Cron、Webhook、Email、Stripe、Billing、Plan 和测试。
3.  生成"现有实现 / 部分实现 / 缺失 / 存在风险"的功能矩阵。
4.  重点核查本文件第 2.3 节中的五项问题。
5.  不修改任何现有生产配置。
6.  输出审计报告和实际实施计划。

### 第二轮：基础安全和正确性修复

先处理：

-   Decline Classification。
-   Stripe Event Idempotency。
-   BYO Key Sync Coverage。
-   Recovery Attribution 旧逻辑。
-   Provider Policy Gate。
-   Email Template Safety。

每项修复都必须先有测试，再进行代码修改。

### 第三轮：按 F1 → F2 → F3 → F4 → F5 → F6 实施

每项功能完成后：

1.  检查现有代码是否已经实现部分能力。
2.  只新增必要的代码和 Schema。
3.  生成 Drizzle Migration。
4.  运行测试。
5.  检查 UI。
6.  检查多租户权限。
7.  检查错误和回滚路径。
8.  生成阶段报告。

### 第四轮：生产准备

-   检查所有环境变量。
-   检查 Stripe Sandbox。
-   检查真实邮件供应商审批。
-   检查 Cron。
-   检查 Webhook。
-   检查数据库备份。
-   检查错误日志。
-   检查数据删除和断开连接。
-   进行端到端回归。

### 第五轮：交付

最终输出：

1.  已完成的功能。
2.  仅完成部分的功能。
3.  未完成的功能及原因。
4.  数据库迁移清单。
5.  新增依赖和开源许可证清单。
6.  环境变量变化。
7.  测试结果。
8.  生产门禁状态。
9.  需要人工处理的事项。
10. 下一阶段建议。

**禁止为了让报告显示"全部完成"而跳过测试、供应商审核、真实 Stripe
Sandbox 验证或生产安全门禁。**

------------------------------------------------------------------------

# 21. 官方技术资料与开源项目参考

以下资料以 2026-12-02 为检索基准。Codex
在具体实现时仍须检查官方文档和项目当前版本。

## Stripe 官方文档

1.  [Stripe Revenue
    Recovery](https://docs.stripe.com/billing/revenue-recovery)
2.  [Stripe Smart
    Retries](https://docs.stripe.com/billing/revenue-recovery/smart-retries)
3.  [Stripe Webhooks](https://docs.stripe.com/webhooks)
4.  [Stripe Event Types](https://docs.stripe.com/api/events/types)
5.  [Stripe Invoice Object](https://docs.stripe.com/api/invoices/object)
6.  [Stripe Hosted Invoice
    Page](https://docs.stripe.com/invoicing/hosted-invoice-page)
7.  [Stripe Customer
    Portal](https://docs.stripe.com/customer-management)
8.  [Stripe API Keys](https://docs.stripe.com/keys)
9.  [Stripe Restricted API
    Keys](https://docs.stripe.com/keys/restricted-api-keys)

## 邮件发送与合规

1.  [Resend Acceptable Use
    Policy](https://resend.com/legal/acceptable-use)
2.  [Amazon SES Tenant
    Management](https://docs.aws.amazon.com/ses/latest/dg/tenants.html)
3.  [Amazon SES Tenant-level Suppression
    Lists](https://aws.amazon.com/about-aws/whats-new/2026/06/amazon-ses-tenant-level-suppression-lists/)
4.  [Postmark --- Sending on behalf of
    customers](https://postmarkapp.com/support/article/how-do-i-send-email-on-behalf-of-my-customers)
5.  [Microsoft Graph --- Send
    Mail](https://learn.microsoft.com/en-us/graph/api/user-sendmail?view=graph-rest-1.0)
6.  [Microsoft Graph
    Permissions](https://learn.microsoft.com/en-us/graph/permissions-reference)
7.  [Gmail API ---
    Sending](https://developers.google.com/workspace/gmail/api/guides/sending)
8.  [FTC CAN-SPAM Compliance
    Guide](https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business)

## 开源项目

1.  [Invoice Ninja](https://github.com/invoiceninja/invoiceninja)
2.  [ERPNext](https://github.com/frappe/erpnext)
3.  [Novu](https://github.com/novuhq/novu)
4.  [BullMQ](https://github.com/taskforcesh/bullmq)
5.  [Trigger.dev](https://github.com/triggerdotdev/trigger.dev)
6.  [React Email](https://github.com/resend/react-email)
7.  [PostHog](https://github.com/PostHog/posthog)

------------------------------------------------------------------------

## 最终产品决策摘要

Oweline 不应该成为又一个重复 Stripe Smart Retries 的 Dunning Tool。

它应该成为一个专门处理 Stripe 账款异常的轻量级运营层：

-   发现异常。
-   判断下一步。
-   分配负责人。
-   记录客户承诺和争议。
-   帮助客户完成付款。
-   保留操作证据。
-   解释回款来源。
-   主动提醒需要处理的事项。

**最终竞争优势不是"自动发送了多少封邮件"，而是"每一笔异常账款都能够被准确理解、持续跟进、可靠核对，并且有证据证明最终发生了什么"。**

这是本次所有产品、技术和商业优化必须共同服务的方向。
