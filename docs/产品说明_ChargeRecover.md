# ChargeRecover 产品说明书（V1.0 · Phase 1 完成）

> 本文档基于对代码库（`charget/`，commit `d13e886`）的逐文件核实编写，描述的是**当前实际已实现**的功能与逻辑，非规划愿景。调研方请以此为事实基础。

---

## 1. 一句话定位

**ChargeRecover 是面向美国市场、基于 Stripe Connect 的 B2B 应收账款回收与失败支付催收 SaaS**：自动识别逾期发票与失败付款、按失败原因分类、按可配置规则起草催收邮件、人工审批后发送，并将回款归因区分「Stripe 自动重试挽回」与「我方跟进挽回」。

**产品理念（与主流竞品的刻意差异点）**：不做无人值守的自动轰炸机器人（"Not another dunning robot"），核心叙事是——
1. **每封敏感邮件先经人工审批**（B2B 关系保护）；
2. **回款归因透明**（让客户知道自己付的钱换回了什么）；
3. **按成功计费倾向**（Billing 页文案："success-based pricing means you keep the upside"）。

---

## 2. 核心功能（P0 八项，全部已实现且可操作）

### 2.1 Stripe Connect 授权连接
- 路径：Settings 页 → Connect。
- **Mock 模式**：一键模拟授权完成，写入演示 Stripe 账户（`acct_1DemoMerchant`，read-only scope）。
- **Live 模式**：真实 Stripe Connect OAuth（`/api/stripe/oauth/start` → Stripe → `/api/stripe/oauth/callback` 换 token），scope 为 `read_only`——产品**只读发票与支付事件，绝不触碰客户资金**。
- Access token 以 **AES-256-GCM** 加密落库（`access_token_encrypted`）。

### 2.2 数据同步（Webhook + 对账）
- **Webhook**：`/api/webhooks/stripe/connect`，平台级 Connect webhook。Live 模式做签名验证（`STRIPE_CONNECT_WEBHOOK_SECRET`）并按 `event.account` 路由到对应租户。
- **幂等**：所有事件先按 `event.id` 唯一索引写入 `stripe_events` 表（`onConflictDoNothing`），重复事件直接返回 422，**保证零重复处理**。
- **每日对账 Cron**：`POST /api/cron/reconcile`（`CRON_SECRET` Bearer 保护），live 模式全量拉取 open 发票校准；另提供 Dashboard 内「Sync now」手动按钮。
- **模拟事件按钮**（mock 模式开发者控制卡）：Simulate payment failed / invoice paid / recovery，走与 live 完全相同的 webhook 处理代码路径——逻辑真实性可测。

### 2.3 失败原因四分类（核心差异化能力）
`decline_code → 分类` 映射函数（纯函数，有单测）：

| 分类 | 触发 decline codes | 催收策略含义 |
| --- | --- | --- |
| `soft` | generic_decline、insufficient_funds、try_again_later、processing_error、do_not_honor、reenter_transaction、temporary_decline；**未知码保守归此类** | 客户大概率愿意付，友好提醒即可 |
| `expired` | expired_card | 提示更新卡片 |
| `hard` | card_lost、stolen_card、fraudulent、do_not_try_again | **不催付款**，仅温和提示更换支付方式 |
| `invoice_unpaid` | 无 decline code（纯逾期发票，非卡片失败） | 经典 dunning 序列 |

### 2.4 催收规则配置（Rules 页）
- 维度：失败分类 × 逾期天数（offset days）→ 语气（friendly / firm / final）+ 是否需要人工审批。
- 内置 11 条默认模板（首次连接自动播种）：
  - invoice_unpaid：Day 0/7 friendly → Day 14 firm → Day 30 final（全部需审批）；
  - soft：Day 0/3/7（无需审批，自动发送）；
  - expired：Day 0/3/7（无需审批）；
  - hard：仅 Day 0 温和提示（无需审批）。
- 规则可启停，按 (org, category, offsetDays) 唯一约束。

### 2.5 催收引擎（产品心脏）
`POST /api/cron/dunning` 每小时执行 + Dashboard「Run dunning cycle」手动触发。逻辑链：

1. 遍历有活跃连接的 org → 取所有 `open` 状态发票；
2. 取每张发票**最近一次失败记录**决定分类（无失败记录 → invoice_unpaid）；
3. **锚点时间** = 失败发生时间（有失败时）或发票到期日（无失败时）；
4. 对照规则表，凡「锚点至今 ≥ offsetDays」且**该规则未对此发票生成过事件**（按 invoiceId+ruleId 查重）→ 创建 dunning_event（需审批 → `awaiting_approval`，否则 `pending`）；
5. 发送前逐条跑**暂停判定**（纯函数，有单测）：
   - 客户已退订（suppression_list 命中）→ **skip**；
   - 发票已付/已作废 → **pause**；
   - 发票有 open dispute → **pause**；
   - 24 小时发送上限（MAX_SENDS_PER_24H = 5）→ **pause**；
6. 邮件经品牌模板渲染（含品牌名、发票金额、Stripe 付款链接、Reply-To、HMAC 签名的退订链接）后发出。

**审批队列（Approvals 页）**：`awaiting_approval` 事件列表（客户/金额/规则/语气/逾期天数），逐条 Approve & send 或 Skip。

### 2.6 Dashboard Overview
- 4 张 KPI 卡：待回款总额、已逾期总额、Stripe 自动挽回数（4）、我方跟进挽回数（0）；
- **逾期账龄三色柱状图**：0–30d（靛蓝）/ 31–60d（琥珀）/ 61+d（红）——账龄越深越红；
- **挽回归因卡**：Stripe 自动 vs 我方跟进占比条 + 总解决数；
- 近期催收动态表 + 开发者模拟控制卡。

### 2.7 Invoices 列表
- 全量发票表（当前种子数据 40 张：约 14 张 open 且分布在 0–30/31–60/61+ 逾期区间），字段：客户/金额/到期日/逾期天数/状态/Stripe 链接；
- 状态筛选（all/open/paid/void/uncollectible）；
- **CSV 导出**：`GET /api/invoices/export`。

### 2.8 免费健康检查（获客漏斗入口）
- 公开页 `/audit`（无需注册）：mock 模式基于演示数据集计算——
- 点击「Run health check」→ 生成随机 token → 跳转可分享报告页 `/audit/report/[token]`；
- 报告内容（**只陈述事实，无预测无估算**）：90 天窗口内逾期总额（$14,950）、待回款总额（$16,850）、扫描发票数（36）、三档账龄分布表、12 笔失败付款中 4 笔已解决且 100% 由 Stripe 自身重试挽回；
- 报告尾部 CTA："用你自己的数据试试 — 登录"。

### 2.9 订阅计费（Billing 页）

#### 三档套餐与功能区分（当前定价页文案的完整还原）

| 能力 | Starter · $29/mo | Growth · $79/mo（推荐） | Scale · $199/mo |
| --- | :---: | :---: | :---: |
| 套餐定位文案 | 最高 $10k/月挽回量 | 适合积极催收应收账款的团队 | 大业务量，专属支持 |
| Stripe Connect 同步 | ✓ | ✓（含 Starter 全部） | ✓（含 Growth 全部） |
| 智能催收引擎（四分类 + 规则序列） | ✓ | ✓ | ✓ |
| 挽回归因（Stripe 自动 vs 我方） | ✓ | ✓ | ✓ |
| 自定义规则工作流（分类×天数×语气配置） | — | ✓ | ✓ |
| 审批队列（Approve & send / Skip） | — | ✓ | ✓ |
| CSV 导出 | — | ✓ | ✓ |
| 优先支持 | — | — | ✓ |
| 健康检查报告品牌定制（去 ChargeRecover 品牌，打上客户自己的品牌） | — | — | ✓ |
| 多组织（Multi-org） | — | — | ✓（标注"即将推出"） |

**分档逻辑（定价页当前隐含的设计意图）**：
- **Starter → Growth 的分界是"控制权"**：基础自动化（连接+引擎+归因）人人都有；但规则定制、审批队列、CSV 导出属于"团队级应收管理"能力，锁在 Growth——即把「一个人用」和「团队认真管账」作为第一道付费墙。
- **Growth → Scale 的分界是"规模与品牌"**：优先支持是服务分层；报告品牌定制面向要把健康检查报告发给客户的场景（ agency / 会计服务商 / 计费外包）；multi-org 预留集团/多品牌客户。

#### 当前实现状态（必须如实说明）
1. **功能门禁（feature gating）代码尚未实现**——当前构建中上述分档功能全部对任意用户开放（mock 模式可操作全部 P0 功能）；三档区分目前停留在定价页文案与 `plans_billing` 表的套餐记录层面，无任何运行时拦截。
2. **Starter 的 $10k/月挽回量上限没有任何计量与超额处理代码**（无用量计数、无超额降级/拦截逻辑）。
3. Mock 模式：Simulate subscribe 直接在 `plans_billing` 写入套餐（active，30 天周期）；Live 模式：`/api/stripe/checkout` 创建真实 Stripe Checkout Session（价格 ID 走 `STRIPE_PRICE_STARTER/GROWTH/SCALE` 环境变量），另有 `/api/stripe/portal` 账单门户路由。订阅 webhook（`customer.subscription.*` / `invoice.paid` 同步订阅状态）未实现，live 模式下订阅状态目前不会自动回写。

---

## 3. 整体逻辑架构

### 3.1 技术栈
| 层 | 选型 |
| --- | --- |
| 框架 | Next.js 15.5.28（App Router + Turbopack，前后端一体）+ React 19 + TypeScript 5 |
| UI | Tailwind CSS v4 + 手写 shadcn 风格组件库（cva 变体、语义化 CSS 令牌，深色侧栏 #0b1023 + 浅色内容，Indigo 主色） |
| 数据库 | Drizzle ORM + **PGlite 内嵌 Postgres**（本地零配置；schema 完整保留 Postgres 语法，上线仅换 Neon 驱动不改表结构） |
| 认证 | Auth.js v5（Credentials Provider，演示账号 `demo@charget.app`） |
| 支付 | Stripe SDK 23（Connect OAuth、Webhook、Checkout、Portal） |
| 邮件 | Resend SDK（live）+ 本地 outbox 表（mock） |
| 校验 | zod 4 |
| i18n | cookie 驱动，EN / 简体中文全页双语 |

### 3.2 混合数据层（本架构最重要的设计）
`STRIPE_MODE = mock | live` 环境开关切换，两者实现同一 `StripeProvider` 接口：
- **mock**：内置种子数据（1 org / 10 客户 / 40 发票 / 10 失败记录），零外部账号即可完整体验全部链路；
- **live**：真实 Stripe SDK + Connect OAuth + 签名 webhook；
- **关键约束**：mock 的模拟事件走与 live **完全相同**的事件处理函数（`handleStripeEvent`），保证"演示即真实逻辑"。
邮件层同理：`RESEND_MODE=mock` 写 outbox（Dashboard 可预览每封邮件 HTML），live 走 Resend。

### 3.3 数据模型（13 张表）
```
users / accounts / sessions / verification_tokens   ← Auth.js v5 标准四表
orgs                                                 ← 租户根（品牌名、Reply-To、时区）
stripe_connections                                   ← Connect 连接（token 加密存储）
customers                                            ← Stripe 客户映射 + billing_contacts (jsonb，预留)
invoices                                             ← 发票（金额分、状态、到期日、dispute_open）
payment_failures                                     ← 失败记录（decline_code + 四分类 + 归因）
dunning_rules                                        ← 规则（org × 分类 × 天数唯一）
dunning_events                                       ← 催收事件（pending/awaiting_approval/sent/paused/skipped）
suppression_list                                     ← 退订抑制
plans_billing                                        ← 订阅计划
audit_reports                                        ← 健康检查报告（token + summary_json）
stripe_events                                        ← webhook 幂等表（event.id 唯一）
email_outbox                                         ← mock 邮件存档
```

### 3.4 事件处理矩阵（`handleStripeEvent`）
| Stripe 事件 | 处理 |
| --- | --- |
| `invoice.payment_failed` | 记 decline_code + 四分类落库 |
| `invoice.paid` | 发票标记 paid → **归因**：已发过催收邮件则 `our_flow`，否则 `stripe_auto` → 该发票所有未发事件置 skipped |
| `invoice.voided` / `invoice.marked_uncollectible` | 更新状态 + 停发待审批事件 |
| `charge.dispute.created` | 发票 dispute_open=true → 引擎自动暂停 |

### 3.5 安全设计
- Stripe access token：AES-256-GCM（iv.tag.ciphertext 格式）；
- 退订 token：HMAC-SHA256 签名（`/api/unsubscribe/[token]`），验证用 `timingSafeEqual` 防时序攻击；
- Webhook：live 强制验签，事件幂等；
- Cron 路由：`CRON_SECRET` Bearer 校验（可选）；
- 认证：全部 `/dashboard/*` 服务端 session 校验，未登录 307 跳登录页。

### 3.6 催收邮件模板（当前实现）
三档语气（friendly/firm/final）单模板：品牌抬头 + 语气开场白 + 发票明细表（编号/金额/到期日/分类）+ 靛蓝「View & pay invoice」按钮（Stripe hosted URL）+ 「已付请忽略/直接回复」+ 代发声明 + 退订链接。英文邮件文案，面向美国 B2B 客户。

---

## 4. 当前开发进度

### 4.1 已完成（Phase 1，4 次提交）
| 模块 | 状态 |
| --- | --- |
| P0 八项功能 | ✅ 全部实现、可操作、经浏览器全链路验证（模拟失败→催收→审批→发送→outbox） |
| 13 表 schema + PGlite 自动建表播种 | ✅ |
| Mock/Live 双数据层 + 幂等 webhook | ✅ |
| 四分类映射 + 催收引擎 + 暂停判定（纯函数） | ✅ |
| AES-256-GCM / HMAC / 验签 | ✅ |
| 测试 | ✅ Vitest 5 文件 32 用例全绿（分类/加密/CSV/引擎规则与暂停/i18n 字典奇偶），`tsc --noEmit` 零错误 |
| UI 重设计 | ✅ 深色侧栏+浅色内容、营销页大胆化、账龄三色语义、中英双语切换 |

### 4.2 未实现 / 已知限制（如实列出）
1. **Live 模式未经真实 Stripe 端到端验证**——代码路径完整（OAuth 换 token、webhook 验签、Checkout、Portal），但尚未用真实 Stripe 账户跑通联调。
2. **未部署生产环境**——当前仅本地运行；Neon 迁移、发送域（SPF/DKIM/自定义子域）、`CRON_SECRET` 生产值均未配置。
3. **`rule.recipients` 配置未生效**——规则页可配置收件人，但引擎目前固定发给 `customer.email`；`customers.billing_contacts` 字段已建未用。**多收件人路由（如 AP 部门、客户经理抄送）是待实现的承诺缺口。**
4. **24h 发送上限的统计粒度是全局而非按客户**——引擎统计的是全系统 24h 内 sent 数（应改为 per-customer），高并发下可能误伤。
5. 单 org / 单用户：无团队成员邀请、角色权限（orgs 表已有 owner 概念但无成员表）。
6. P1 功能全部未启动：Slack 通知、AI 起草个性化邮件、优先级行动清单、多 org 支持。
7. 邮件模板为单布局三语气，无按分类的差异化正文深度（hard 类和 invoice_unpaid 类正文差异仅限语气词）。
8. 健康检查目前只能用演示数据——"连接自己的 Stripe 做免注册检查"需要额外 OAuth 匿名流程，未实现。
9. 无重复支付提醒（发票部分支付、分期场景）、无信用期条款（Net 15/30/60）感知——锚点统一用到期日或失败日。
10. 归因逻辑是简化版：`invoice.paid` 时只看"是否曾发送过催收邮件"，未考虑时间窗口（如发送后 90 天内付款才算我方归因）。

---

## 5. 商业模式要点（当前实现所体现的）
- **订阅制三档**（$29/$79/$199），文案强调 success-based；
- **免费健康检查作为获客钩子**：无需注册 → 出报告 → 报告页 CTA 引导登录——当前为演示数据，真实价值依赖接入用户自己的 Stripe；
- 产品宣称的价值锚点：**不碰资金（只读）+ 审批制（关系安全）+ 归因透明（可度量 ROI）**。

