# ChargeRecover 产品说明（V1.3 当前实现版）

> 文档日期：2026-10-22
> 代码目录：`C:\Users\Stell\Desktop\Project\ChargeRecover\charget`
> 文档性质：基于当前代码、测试与运行路径的产品事实说明，不是未来路线图。
> 重要原则：本文只描述已经实现或被明确标记为限制的能力；未实现能力不包装成套餐权益。

---

## 1. 产品定位

ChargeRecover 是一个面向 B2B 订阅制或发票制商家的 **Stripe 应收催收与回款恢复工作台**。

它解决的不是“如何再写一封催款邮件”，而是从失败支付到回款归因的整条运营链路：

1. 连接商家的 Stripe Connect 账户；
2. 同步发票、客户和支付失败记录；
3. 判断失败原因属于软拒付、卡片过期、硬拒付还是发票未付；
4. 按失败类别和逾期天数生成催收节奏；
5. 默认进入人工审批，建立信任后再渐进放权为自动发送；
6. 通过品牌化邮件触达付款人；
7. 在 Dashboard 区分 Stripe 自动挽回与我方催收挽回；
8. 用退订、争议、承诺付款日、24 小时频率上限等条件避免骚扰和重复催收。

核心价值主张：

> 先找出钱卡在哪里，再用可控、可审计、可解释的方式把回款流程跑起来。

当前产品不是完整的应收账款 ERP，也不是会计系统。它的现阶段边界是 **Stripe 单一支付数据源 + 邮件催收 + 内部通知 + 回款分析**。

---

## 2. 目标用户与真实痛点

### 2.1 目标用户

- 美国市场使用 Stripe 的 B2B SaaS、代理机构、服务型企业；
- 月均开票规模约 `$40k` 至 `$200k` 的中小团队；
- 财务/运营只有 1-3 人，无法长期手工追踪失败扣款；
- 创始人或财务负责人需要知道“哪些回款是我们催回来的”；
- 团队希望在自动化和客户关系之间保留人工审批控制。

### 2.2 直接痛点

| 痛点 | ChargeRecover 当前响应 |
| --- | --- |
| Stripe 只提示失败，不告诉团队下一步该做什么 | 按失败原因分类并生成不同语气、不同 CTA 的催收节奏 |
| 财务不知道先处理哪类失败 | Dashboard 提供待回款、逾期总额、账龄分布和失败分类 |
| 自动催收容易误伤客户关系 | 默认需要审批，可按分类渐进放权 |
| 过度催收、重复发送、客户已付费仍被催 | 24 小时上限、已付/作废/争议暂停、退订抑制、承诺付款日暂停 |
| 无法区分 Stripe 自动重试与团队催回 | 归因记录区分 `stripe_auto` 与 `our_flow` |
| 未接入前看不到产品价值 | 公开健康检查使用演示数据生成账龄与失败报告 |
| 不想绑卡试用 | 14 天免费试用，不要求信用卡 |

---

## 3. 用户使用逻辑

### 3.1 公开获客路径

```text
访问首页/定价页
  → 运行免费应收健康检查
  → 获得 30 天有效的随机 token 报告
  → 查看逾期总额、账龄、失败次数、Stripe 自动挽回比例
  → 注册 14 天试用
```

公开审计页 `/audit` 不需要登录。匿名访问时，系统使用内置 Demo 组织的数据生成报告；登录用户运行审计时使用自己组织的数据。

报告地址为 `/audit/report/[token]`，特点：

- token 为随机 UUID 字符串；
- 报告默认 30 天过期；
- 访问时禁止搜索引擎索引；
- 使用 `no-referrer`；
- 不暴露客户姓名或发票明细，只展示聚合指标。

### 3.2 新用户注册路径

```text
注册邮箱、密码、品牌名、开票规模、开票平台
  → 创建用户
  → 创建组织
  → 创建 disconnected 的 Stripe 连接占位
  → 生成 14 天 trial 计费行
  → 写入四类默认催收规则
  → 自动登录进入 Dashboard
```

试用状态：

- 试用期为 14 天；
- 不要求信用卡；
- 功能级别等同 Growth 能力；
- 不设置开票额上限；
- 试用过期后由解析器懒降级为只读，不要求定时任务先跑。

### 3.3 连接 Stripe 路径

#### Mock 模式

用于本地审核：

1. 用户点击模拟连接；
2. 系统把连接状态改为 active；
3. 同步约 40 张演示发票和客户；
4. 生成失败支付记录；
5. 立即生成一份可查看的健康报告；
6. Dashboard 出现演示数据。

#### Live 模式

1. 用户点击 Connect Stripe；
2. `/api/stripe/oauth/start` 生成 OAuth state 并跳转 Stripe；
3. Stripe 回调 `/api/stripe/oauth/callback`；
4. 系统校验 state，交换 access token，加密后保存；
5. 通过 provider reconcile 拉取账户与发票数据；
6. Connect Webhook 持续接收失败、已付、作废和争议事件；
7. 平台订阅 Webhook 独立接收 `customer.subscription.*`，不与连接账户事件混用。

真实 OAuth 只在 `STRIPE_MODE=live` 时开放。非 live 模式会拒绝真实 OAuth，避免 mock 数据与真实授权混淆。

### 3.4 催收执行路径

```text
发票逾期
  → 引擎匹配失败分类和规则 offsetDays
  → 生成 dunning_event
  → requireApproval=true：进入审批队列
  → requireApproval=false：仅在分类已通过证据门槛后直接发送
  → 暂停条件检查
  → 写入 email_outbox
  → 邮件发送成功/失败可追踪
  → 客户付款后 Webhook 更新发票状态
  → 计算挽回归因
```

手动路径：

- Dashboard 可立即运行一次催收周期；
- Approvals 页可单条批准、批量批准、跳过或暂缓；
- 规则页可编辑默认规则、开启自动发送、添加自定义节点；
- Outbox 页可检查所有模拟或真实邮件发送记录。

### 3.5 试用到期与付费路径

```text
trial
  → 到期：read_only
  → 选择 Starter/Growth：mock 模拟订阅或 live Stripe Checkout
  → active paid tier
  → canceled：read_only
```

只读状态仍可查看：

- Dashboard 汇总；
- 发票和历史数据；
- 历史报告。

只读状态不能：

- 审批或发送；
- 修改/新增催收规则；
- 配置通知；
- 导入历史发票；
- 导出 CSV；
- 运行催收周期。

### 3.6 Demo 路径

本地审核账号：

- 邮箱：`demo@charget.app`
- 密码：`demo1234`
- 仅在非 production、mock 模式的本地环境可用。

Demo 账号使用独立的 Demo 档位，可完整操作模拟连接、模拟支付失败、模拟付款、催收、审批和发信链路。生产环境即使误设 `STRIPE_MODE=mock`，Demo 登录和模拟操作也会被服务端拒绝。

---

## 4. 已实现的核心功能

### 4.1 认证与账号

- 邮箱密码注册；
- 邮箱密码登录；
- 密码使用 scrypt 哈希；
- 登录失败进程内限流；
- Demo 一键登录；
- 忘记密码；
- 一小时有效的一次性密码重置 token；
- 重置 token 在改密前原子删除，避免并发复用；
- 登出。

当前限制：

- 尚未实现注册邮箱验证；
- 尚未实现账号自助删除；
- 登录限流为单进程内存，生产多实例需要 Redis 等共享限流。

### 4.2 Stripe Connect 与同步

- mock/live provider 统一接口；
- Stripe Connect OAuth；
- access token AES-256-GCM 加密存储；
- 每日对账 HTTP 路由；
- 手动立即对账；
- 发票历史导入；导入默认暂停，需按账龄桶确认后才可催收；
- 平台级 Connect Webhook；
- 平台订阅 Webhook（独立 endpoint 与 secret）；
- Webhook `event.id` 幂等；
- `event.account` 必须与本地连接账户完全一致；
- mock Webhook 在 production 被禁用。

### 4.3 失败原因分类

系统把失败拆成四类：

| 分类 | 典型原因 | 策略含义 |
| --- | --- | --- |
| Soft decline | `insufficient_funds`、`generic_decline`、`processing_error` 等 | 可礼貌重试，但不盲目高频 |
| Expired | `expired_card`、银行账户验证失败 | 引导更新支付方式 |
| Hard decline | `card_lost`、`stolen_card`、`fraudulent`、账户关闭等 | 不自动重试扣款，要求换支付方式 |
| Invoice unpaid | 无扣款失败 code 的未付发票 | 标准发票提醒与付款链接 |

未知但非空的 decline code 保守归入 soft；无 code 归入 invoice_unpaid。

### 4.4 催收规则

默认规则模板：

- Invoice unpaid：Day 0 / 7 / 14 / 30，全部默认需要审批；
- Soft decline：Day 0 / 3 / 7，全部默认需要审批；
- Expired card：Day 0 / 3 / 7，全部默认需要审批；
- Hard decline：Day 0，默认需要审批；
- 每条规则可配置语气、收件人（`billing` 或具体邮箱）和启用状态；
- 可新增自定义催收节点，范围为失败后第 0-180 天；
- Starter 每个分类最多 4 条规则；
- Growth/Scale 不限规则数量。

### 4.5 审批与渐进放权

- 未审批事件进入 `/dashboard/approvals`；
- 支持逐条批准、批量批准、跳过、暂缓 7 天；
- 超过 7 天仍未处理的审批自动跳过，避免队列堆积；
- 规则页按分类展示发送数量和催回数量；
- 普通“保存规则”表单不能改变审批状态；
- 一个分类至少完成 5 次已发送事件并产生 1 笔 `our_flow` 归因回款后，才可显式切换为自动发送；
- 争议事件会触发“信任回撤”：该组织所有规则重新要求人工审批。

### 4.6 暂停、抑制与恢复

发送前检查：

- 客户已在 suppression_list：跳过；
- 发票已支付、作废、不可收回或争议中：暂停；
- 存在未来承诺付款日：暂停；
- 同一组织最近 24 小时发送已达 5 封：暂停；
- 历史导入发票未确认：不进入催收。

暂停不是永久终态。每轮引擎会重新评估 paused 事件；条件解除后回到 pending，并在同轮发送通道中处理。

### 4.7 邮件发送与发件箱

- 每封邮件使用品牌名、回复邮箱和发票付款链接；
- 按失败分类选择 CTA；
- 对品牌名、客户名、发票号、链接做 HTML 转义；
- 邮件带退订链接；
- 发送前写入 email_outbox；
- mock 模式直接标记 sent；
- live 模式调用 Resend；
- Resend 失败时将 outbox 标记为 failed；
- 幂等键保证同一事件、同一收件人不重复发送已成功消息；
- production/live 下必须使用 `RESEND_MODE=live` 且 API key 可用；否则 outbox 标记 failed；
- 收件人路由：
  - Starter：客户邮箱 + 最多 1 个账单联系人；
  - Growth/Scale：客户邮箱 + 全部已保存账单联系人 + 规则中配置的额外邮箱；
  - 规则 recipients 字段会参与实际发送；
  - 每个实际收件人分别检查 suppression_list。

当前限制：

- 未出售自定义发件域；
- Resend live 和域名验证尚未完成真实联调；
- 幂等基于 outbox 查询与 HTML 标记，不是数据库级唯一约束；durable claim 仍需 schema 审批。

### 4.8 退订

- 邮件中的 GET 链接只展示确认页；
- 用户点击确认按钮后通过 POST 写入 suppression_list；
- 避免邮件安全扫描器预取链接导致误退订；
- 重复 POST 具有幂等查询保护。

### 4.9 Dashboard 与发票

Dashboard 当前展示：

- 待回款总额；
- 逾期总额；
- Stripe 自动挽回；
- 我方催收挽回；
- 账龄分布；
- 挽回归因占比；
- 近期催收动态；
- 发送邮件数量；
- 本地开发者模拟控件（仅本地 mock）。

Invoices 页支持：

- 状态筛选；
- 当前为最多 100 条列表，尚无真正分页；
- CSV 导出；
- 逾期天数；
- 争议与承诺付款日状态；
- 空态引导连接或导入。

CSV 已做公式注入防护。

### 4.10 联系人与电话跟进

- 客户可保存多个账单联系人；
- 规则中的 recipients 支持 `billing` 和具体邮箱，并参与实际投递；
- Dashboard 提供按账龄排序的电话跟进清单；
- 可记录 connected / promised / no_answer；
- 承诺付款日期会暂停催收；
- 过去日期不会导致永久暂停。

### 4.11 内部通知

支持给付费用户自己发送运营通知，而不是向欠款客户发通知：

- 邮件通知；
- Telegram Bot 通知；
- 审批摘要每天最多一次；
- 单渠道失败只记录日志，不中断整个催收周期；
- 只有至少一个渠道成功时，才更新下一次 digest 的时间；
- 渠道仅接受 email 或 telegram，并校验目标格式。

WhatsApp、Slack、SMS 尚未实现，也未作为套餐权益出售。

### 4.12 公开健康检查

报告指标：

- 近 90 天发票数量；
- 当前待回款；
- 当前逾期；
- 0-30 / 31-60 / 61+ 账龄；
- 支付失败次数和涉及金额；
- 已解决失败数；
- Stripe 自动挽回数量与比例；
- 我方催收挽回数量；
- 报告 30 天过期，并提供 `/api/cron/audit-cleanup` 清理入口。

报告文案遵循“陈述事实”，不承诺未经验证的挽回率。

---

## 5. 三档定价与当前功能区分

### 5.1 Starter — `$49/月`

适合：月均开票规模不超过 `$40k` 的小型 B2B 团队。

包含：

- Stripe 发票同步与 Webhook；
- 四类失败原因分类；
- 默认 Day 0-30 催收节奏；
- 审批队列；
- 邮件发送；
- 邮件/Telegram 内部通知；
- 最多 4 条规则/失败分类；
- 客户邮箱 + 1 个基础账单联系人抄送；
- 渐进自动放权；
- 历史发票导入；
- CSV 导出；
- 挽回归因和 ROI 看板。

边界：

- 不支持多联系人高级路由；
- 不支持超过 `$40k/月` 的月均开票规模进行写入和发送动作。

### 5.2 Growth — `$119/月`

适合：月均开票规模不超过 `$200k`、需要更复杂规则的成长型团队。

在 Starter 基础上增加：

- 不限规则数量；
- 多联系人高级路由；
- 月均开票规模上限提高到 `$200k`。

这两个差异现在都有真实用户路径：规则页可新增自定义节点；规则中配置的收件人会参与发信，Growth 可路由到多个账单联系人或额外邮箱。

Growth 不是靠“一个抽象功能”收溢价，而是同时购买：

1. 更高发票处理带宽；
2. 无规则数量上限；
3. 多联系人运营复杂度支持。

### 5.3 Scale — Contact Sales

适合：需要定制月均开票规模、安全审查和合同条款的高业务量团队。

公开页面不标固定价格，不把未实现功能写成套餐权益。

当前状态：

- 不提供自助订阅；
- 不提供 API、SLA、自定义发件域、白标报告、专属支持或 Slack/AI；
- 通过销售邮箱讨论用量与安全协议；
- 在正式合同前，产品能力仍以当前已实现范围为上限。

### 5.4 14 天 Trial

- 不要求信用卡；
- 功能级别等同 Growth；
- 无开票规模限制；
- 到期后只读；
- 数据保留；
- 不自动扣费。

### 5.5 只读状态

- 价格：`$0`；
- 可查看 Dashboard、发票和历史报告；
- 不能发送、审批、修改规则、通知、导入或导出；
- 用于保留数据价值并承接升级，而不是删除账号。

---

## 6. 技术架构

| 层 | 当前实现 |
| --- | --- |
| 前端 | Next.js 15.5.28 App Router、React 19、Tailwind v4、自定义语义令牌 |
| 认证 | Auth.js v5 Credentials，JWT session |
| 数据库 | Drizzle ORM + PGlite 本地嵌入式 Postgres |
| 数据模型 | 用户、组织、连接、客户、发票、失败、规则、事件、抑制、计费、审计、通知、Webhook、Outbox、电话结果 |
| Stripe | mock/live provider，Connect OAuth、Webhook、Checkout、Portal |
| 邮件 | mock outbox / Resend live |
| 通知 | 邮件 + Telegram Bot API |
| 图表 | Recharts |
| 测试 | Vitest |
| 语言 | English / 简体中文，默认 English |
| 主题 | Light / Dark，右上角切换 |

### 6.1 Mock 与 Live 的边界

`STRIPE_MODE=mock`：

- 使用内置 Demo/模拟数据；
- 模拟 OAuth；
- 模拟失败和付款事件；
- 不调用真实 Stripe；
- 非 production 才允许 Demo 和开发者模拟 action。

`STRIPE_MODE=live`：

- 真实 Stripe OAuth、Webhook、Checkout、Portal；
- 禁止 Demo 登录；
- 禁止模拟事件；
- 需要完整 Stripe 环境变量；
- 尚未完成真实账户联调。

`RESEND_MODE` 独立控制邮件：

- 非 live：写 outbox 并标记 sent；
- live：调用 Resend，需要 API key 和发件地址。
- production/live 环境未配置 Resend live 时，发送任务失败并保留 failed 记录。

---

## 7. 安全与多租户控制

当前已实现：

- 所有 Dashboard 页面按 session 用户所属组织查询；
- 发票通过 connection 归属组织；
- 催收事件通过 rule 归属组织；
- 审批、跳过、暂缓、电话结果均做归属校验；
- 导出按组织 connection 过滤；
- 组织设置按 ownerUserId 查询；
- Demo 仅在本地非 production mock 可用；
- 模拟 action 有服务端守卫；
- Cron 在 production/live 必须提供 `CRON_SECRET`；
- Cron 密钥使用常量时间比较；
- Connect Webhook 要求账户完全匹配；
- 平台订阅 Webhook 使用独立 endpoint，Connect endpoint 不接受 `customer.subscription.*`；
- 重复 Webhook 事件幂等；
- 密码重置 token 原子消费；
- HTML 模板转义；
- CSV 公式注入防护；
- 退订需要显式 POST 确认。

仍需生产化：

- 多实例共享限流；
- durable 发送 claim；
- 数据库级幂等约束；
- `dunning_events(invoice_id, rule_id)` 唯一约束；
- 邮件验证与账号删除；
- 安全审计和渗透测试；
- live 密钥轮换与最小权限策略。

---

## 8. 当前开发进度

### 已完成并验证

- 本地 Next.js 应用可构建、可运行；
- mock/live 数据层；
- Stripe Connect 与 Webhook 路由；
- 失败分类；
- 默认与自定义催收规则；
- 审批、批量审批、跳过、暂缓；
- 发送 outbox、退订、幂等标记；
- 多租户归属校验；
- 14 天试用、只读与付费状态机；
- Starter/Growth 自助订阅；
- Scale 联系销售；
- 授权门禁接入审批、规则、通知、导入、运行催收、CSV；
- 公开审计、报告 TTL；
- 真实注册、登录、密码重置、限流；
- 中英文与明暗主题；
- Dashboard 空态与首次激活 CTA。

### 当前验证结果

```text
TypeScript：0 错误
Vitest：15 个测试文件，86 项测试通过
ESLint：0 error，0 warning
Production build：成功，生成 50 个页面
```

### 未完成

- 真实 Stripe 测试账户端到端联调；
- Resend live 投递与发件域验证；
- Neon/生产数据库；
- Playwright E2E；
- CI workflow；
- 多实例共享限流；
- 数据库级发送 claim；
- 邮箱验证和账号删除；
- 自定义发件域、API、Slack、AI、WhatsApp、QuickBooks。

### 下一阶段优先级

1. 先用真实用户审核当前 mock 闭环，确认定价差异是否可感知；
2. 完成 Stripe test mode 的 OAuth、Webhook、Checkout、Portal 联调；
3. 完成 Resend 测试投递与退订实测；
4. 在获得 schema 批准后补 durable claim 与关键唯一约束；
5. 补 Playwright 核心链路和 CI；
6. 最后再评估 WhatsApp、QuickBooks 等高成本集成。

---

## 9. 一句话总结

ChargeRecover V1.3 已经从“UI 原型 + 模拟演示”推进到“有真实注册、试用、只读、套餐门禁、租户隔离、催收审批、发送记录和公开审计”的商业化本地可审核产品；它现在最重要的任务不是再加功能，而是用真实 Stripe 测试账户验证闭环，并用用户反馈继续校准 Starter/Growth 的价值差。
