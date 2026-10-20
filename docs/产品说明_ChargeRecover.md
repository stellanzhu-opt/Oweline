# ChargeRecover 产品说明书（V1.1 · 本地完整版）

> 本文档基于对代码库（`charget/`，commit `fd882ab`，含 4 个 V1.1 提交）的逐文件核实编写，描述的是**当前实际已实现**的功能与逻辑，非规划愿景。所有门禁、定价、数据流的描述均区分「代码真值」与「页面文案」，两者不一致处已明确标注。调研方请以此为事实基础。

---

## 0. 给调研方的重要提示（V1.1 变更摘要与已知问题）

本版本相对上一版说明书（基于 commit `d13e886`）新增了 V1.1 路线图的全部改动：Snooze/承诺付款日、多联系人路由、Telegram 通知、渐进放权、电话清单、ACH 失败码、分类差异化邮件 CTA、争议自动收回放权、真实数据健康检查、定价从 $29/$79/$199 重构为 $49/$119/$249（开票额分档轴）。

**当前最重要的三个未决问题（也是本次调研的重点靶子）**：

1. **免费档/试用机制缺失**：代码中存在一个 `free` 档（`FREE_TIER`），但它是**工程工件**——为了让本地审查版无需订阅即可运行，默认给所有新用户 Growth 级全部功能、无上限。它**不是产品决策**：Billing 页不展示它，没有试用倒计时，没有转化机制。新真实用户进来后是「无限期白嫖全功能」状态。
2. **Growth 档价值传达断裂**：Billing 页文案显示 Growth 相对 Starter 仅新增「自定义规则工作流」一项，但**代码实际门禁了更多能力**到 Growth（Telegram 通知、渐进自动放权、多联系人路由、白标域名）——这些根本没写在定价页上。用户看到的「2.4 倍价格只多一个功能」是文案问题，但即便按代码真值，这个价值阶梯是否成立也需要调研。
3. **Scale 档功能抽象**：「优先支持」（无任何支持系统实现）与「审计报告品牌定制」（报告页无品牌定制功能实现）均无代码支撑；代码真值 Scale 仅比 Growth 多一个 API 开关（同样未实现）。

---

## 1. 一句话定位与产品理念

**ChargeRecover 是面向美国市场、基于 Stripe Connect 的 B2B 应收账款回收与失败支付催收 SaaS**：自动识别逾期发票与失败付款、按失败原因分类、按可配置规则起草催收邮件、人工审批后通过 Email/Telegram 多渠道触达，并将回款归因区分「Stripe 自动重试挽回」与「我方跟进挽回」。

**产品理念（与主流竞品的刻意差异点）**：不做无人值守的自动轰炸机器人（"Not another dunning robot"），核心叙事是——
1. **敏感邮件先经人工审批，但审批是「可赢得的信任」而非永久枷锁**：用户积累发送/回款数据后可一键放权自动发送（渐进放权），出现争议时系统自动收回放权；
2. **回款归因透明**：14 天归因窗口，区分 Stripe 自动挽回与我方挽回，让客户知道付的钱换回了什么；
3. **多渠道触达**：催收动作的执行者（老板/创始人）不在邮箱里——审批提醒与回款通知可推送到 Telegram，后续扩展更多渠道。

---

## 2. 用户使用逻辑（完整旅程）

### 2.1 角色定义

- **产品使用者**：美国 B2B 中小企业中负责应收账款的人——通常是创始人本人、Solo 财务、或 3-10 人团队的财务负责人。他们同时管开票、催款、对账，时间碎片化。
- **最终收件人**：客户公司的 AP（应付账款）部门或决策者。
- **当前演示环境**：`demo@charget.app` 一键登录（Auth.js v5 Credentials），内置 1 个演示 org、10 个客户、40 张发票（覆盖 0-30/31-60/61+ 账龄与四类失败原因）、11 条默认规则。

### 2.2 新用户旅程（从注册到首次回款）

```
注册/登录
  │
  ├─→ Dashboard（空状态或演示数据）
  │
  ├─→ Settings → Connect Stripe
  │     mock 模式：一键模拟授权（read-only scope，token AES-256-GCM 加密落库）
  │     live 模式：真实 Stripe Connect OAuth → 回调换 token
  │
  ├─→ 数据进入（两条路）
  │     a. Webhook 实时：/api/webhooks/stripe/connect（平台级 Connect webhook，
  │        验签 + event.account 路由 + event.id 幂等表防重）
  │     b. 每日对账 Cron：/api/cron/reconcile 拉取 open 发票校准
  │        + Dashboard「Sync now」手动按钮
  │
  ├─→ 规则初始化：首次连接自动播种 11 条默认规则（见 3.4）
  │
  ├─→ 催收引擎每小时运行（或手动触发）
  │     失败发票 → 分类 → 匹配规则 → 生成催收事件
  │     ├─ 需审批规则 → awaiting_approval → Approvals 队列
  │     └─ 自动规则 → pending → 直接发送
  │
  ├─→ 审批与发送（见 2.3）
  │
  └─→ 回款归因 → Overview 看板展示 ROI
```

**⚠️ 冷启动空窗问题（调研靶子）**：新用户连接 Stripe 后，如果近期没有失败支付/逾期发票，Dashboard 是空的——用户在真实失败支付发生前**看不到任何价值**。当前仅有 mock 模式的「模拟事件按钮」和 `/audit` 演示数据健康检查作为补偿，且后者 mock 模式下无真实数据钩子。Stripe API 理论上可回填历史发票数据（当前 reconcile 仅拉 open 发票），但未实现「欢迎向导」式的主动回填。

### 2.3 日常使用循环（已连接用户的典型一天）

1. **收到通知**：Telegram 或邮件收到「审批 digest」（N 条待审催收邮件）或「回款通知」（$X 已挽回）——用户不需要主动打开产品才知道发生了什么。
2. **处理审批**：进入 Approvals 页，逐条看到 客户/金额/规则/语气/逾期天数 → Approve & send / Skip / **Hold 7 天**（客户承诺了付款日时使用，系统自动暂停并到期复活）。
3. **系统自动处理暂停条件**（每条发送前逐项判定，纯函数有单测）：
   - 客户已退订（suppression_list 命中）→ skip；
   - 发票已付/已作废 → pause；
   - 发票有 open dispute → pause；
   - 该客户**未来有承诺付款日**（promised_payment_date）→ pause 至承诺日；
   - 24 小时发送上限（5 封/客户，**按客户计数**——V1.1 修正了原全局计数的 bug，原逻辑会在客户多时误伤全体）；
4. **放权演进**：Rules 页「Automation you earn」卡展示每类失败的 sent/paid 统计 → 数据好则一键切自动发送 → 期间发生 dispute 时系统自动把 org 全部规则重置回 requireApproval。
5. **人机分工**：Overview「电话清单卡」列出 final 已发 + 逾期 ≥30 天的发票——机器的邮件打完了，剩下该打电话的交给用户自己。

### 2.4 数据流转全景

```
Stripe 事件（payment failed / invoice paid / dispute / subscription.*）
  → webhook（幂等入库 stripe_events）
  → 发票 & 失败记录更新
  → decline code 分类（soft / expired / hard / invoice_unpaid，含 ACH 码）
  → 锚点时间（失败时间或发票到期日）+ 逾期天数计算
  → 匹配 dunning_rules（失败分类 × offset days × 语气 × 需审批）
  → dunning_event 创建（awaiting_approval | pending）
  → 暂停判定（6 项条件）
  → 邮件渲染（品牌模板 + 分类差异化 CTA + 收件人路由）
  → 发送（mock: outbox 表 + Dashboard 邮件预览 / live: Resend）
  → 支付成功 → 归因判定（14 天窗口内曾发邮件 → 我方挽回；
     Stripe 自动重试成功 → 自动挽回）
```

---

## 3. 核心功能详述

### 3.1 Stripe Connect 授权连接（Settings 页）
- Mock：一键模拟授权（`acct_1DemoMerchant`，read-only）。Live：真实 Connect OAuth，scope `read_only`——产品**只读发票与支付事件，绝不触碰客户资金**。Token AES-256-GCM 加密（`access_token_encrypted`）。

### 3.2 数据同步
- 平台级 Connect webhook：验签（`STRIPE_CONNECT_WEBHOOK_SECRET`）、按 `event.account` 路由到租户、`event.id` 唯一索引幂等（重复事件 422，零重复处理）。
- 每日对账 Cron + 手动 Sync now。
- Mock 模式开发者控制卡：模拟 payment failed / invoice paid / recovery 按钮，**走与 live 完全相同的 webhook 处理代码路径**。

### 3.3 失败原因四分类（含 ACH，V1.1 增强）

| 分类 | 触发码 | 催收策略 |
| --- | --- | --- |
| `soft` | generic_decline、insufficient_funds、try_again_later、processing_error、do_not_honor、reenter_transaction、temporary_decline、**ACH not_authorized**；未知码保守归此类 | 客户大概率愿意付，友好提醒重试 |
| `expired` | expired_card、**ACH verification_failed** | 提示更新支付方式 |
| `hard` | card_lost、stolen_card、fraudulent、do_not_try_again、**ACH account_closed** 等 | **不催付款**，仅温和提示更换支付方式 |
| `invoice_unpaid` | 无失败记录的纯逾期发票 | 经典 dunning 序列 |

**分类差异化邮件 CTA（V1.1）**：expired→「更新支付方式」按钮、soft→「重试付款」按钮、hard→无催款压力措辞。四分类的价值在「每个桶发出的邮件不一样」，不在桶数。

### 3.4 催收规则（Rules 页）
- 维度：失败分类 × 逾期天数 → 语气（friendly/firm/final）+ 是否需审批。
- 默认 11 条种子规则：invoice_unpaid Day 0/7 friendly → 14 firm → 30 final（全审批）；soft Day 0/3/7（自动）；expired Day 0/3/7（自动）；hard 仅 Day 0（自动）。
- 规则可启停，(org, category, offsetDays) 唯一约束。
- **渐进放权卡（V1.1）**：每类显示累计 sent/paid → 一键切自动发送。

### 3.5 催收引擎
`/api/cron/dunning` 每小时 + 手动触发。逻辑链见 2.4。关键参数：MAX_SENDS_PER_24H=5（按客户）、ATTRIBUTION_WINDOW_DAYS=14、默认规则模板见 3.4。

### 3.6 审批队列（Approvals 页）
- awaiting_approval 事件列表，逐条 Approve & send / Skip / **Hold 7d（V1.1）**。
- Hold 逻辑：写 `promised_payment_date`，引擎暂停至承诺日，到期自动恢复催收。

### 3.7 多联系人路由（V1.1）
- `billing_contacts` 表：发票/客户级别可配置多个收件人，与 customer.email 共同参与路由——兑现「AP 部门路由」承诺。

### 3.8 多渠道通知（V1.1，Path B）
- 统一分发层 `lib/notify/dispatch.ts`：email → outbox/Resend；Telegram → Bot API（`TELEGRAM_BOT_TOKEN`）。
- `notification_channels` 表配置渠道。
- 触发点：审批 digest、invoice.paid 回款通知。
- Settings 页 Notifications 配置卡。
- **注意**：仅实现 Telegram；WhatsApp/SMS 未实现（调研靶子：美国 SMB 的真实主渠道）。

### 3.9 Dashboard Overview
- 4 张 KPI 卡：待回款总额、已逾期总额、Stripe 自动挽回数、我方跟进挽回数。
- 账龄分布图（0-30/31-60/61+ 三色语义柱）。
- 挽回归因卡：自动 vs 我方占比。
- **电话清单卡（V1.1）**：final 已发 + 逾期 ≥30 天发票清单。
- 近期催收动态表 + 开发者控制卡（mock 模式）。

### 3.10 免费健康检查（/audit 公开页 + 报告页）
- 基于数据集计算逾期总额、账龄分布、自动挽回比例，生成随机 token 报告页（不可猜测 URL）。
- **V1.1 新增**：live 模式下「Use your own Stripe data」按钮 → `/api/audit/oauth/start` → 真实 Connect OAuth → 创建 ghost user/org/connection → 对用户真实数据跑健康检查 → 重定向到 token 报告页。mock 模式下此按钮隐藏（不误导）。
- 文案遵循「陈述事实」原则，不做夸大。

### 3.11 订阅收费（Billing 页）
- 三档：Starter $49 / Growth $119（推荐）/ Scale $249，年付约省 20%。
- Mock 模式：一键模拟订阅成功；Live：Stripe Checkout（`subscription_data.metadata.userId` 关联）+ `customer.subscription.*` webhook 同步状态。
- **门禁实现状态**：功能门禁代码（`lib/plans/gating.ts`）已实现开票额分档轴与功能开关矩阵 + 单测，**但门禁检查函数（tierAllows/canAddRule）尚未在业务路由中调用**——即门禁是「已建好但未接线」状态。详见第 5 节。

### 3.12 合规机制
- 退订接口 `/api/unsubscribe/[token]`（HMAC 签名链接）+ suppression_list 生效于发送前判定。
- Cron 路由 `CRON_SECRET` Bearer 保护。
- 邮件模板含品牌名、Reply-To、退订链接。

---

## 4. 挽回归因（收费叙事的地基）

- **我方挽回**：归因窗口（14 天）内曾对发票发送催收邮件 → 后续支付成功记为我方挽回。
- **Stripe 自动挽回**：Stripe Smart Retries 自动重试成功，与我方邮件无重叠窗口 → 记为自动挽回。
- **14 天窗口的由来**：原逻辑「曾发邮件就算我方挽回」在数据上不可信；14 天是行业通用合理区间，也是未来 billing 争议的防御线。
- Overview 展示两条线的金额与占比，ROI = 我方挽回金额 / 月订阅费。

---

## 5. 定价现状（重点：代码真值 vs 页面文案）

### 5.1 当前三档（Billing 页展示）

| | Starter $49/mo | Growth $119/mo（推荐） | Scale $249/mo |
| --- | --- | --- | --- |
| 页面文案展示的功能 | Stripe Connect 同步 / 智能催收引擎 / 挽回归因 / **审批队列** / **CSV 导出** | + 自定义规则工作流（+ 文案未展示的 4 项代码门禁） | + 优先支持 / 审计报告品牌定制 / 多组织（即将推出） |
| 用量上限（页面文案） | ~~每月挽回量 $10k~~（**文案已过时**） | 未标明 | 未标明 |

### 5.2 代码门禁真值（`lib/plans/gating.ts`）

| 能力 | Starter | Growth | Scale |
| --- | :---: | :---: | :---: |
| 审批队列 approvals | ✓ | ✓ | ✓ |
| CSV 导出 | ✓ | ✓ | ✓ |
| 自定义规则 customRules | ✓ | ✓ | ✓ |
| 白标域名 customDomain | — | ✓ | ✓ |
| **多渠道通知 notifications（Telegram 等）** | — | ✓ | ✓ |
| **渐进自动放权 gradualDelegation** | — | ✓ | ✓ |
| **多联系人路由 multiContact** | — | ✓ | ✓ |
| API | — | — | ✓ |
| 规则数上限/类 | 4 | ∞ | ∞ |
| **开票额上限（近 90 天月均）** | $40k | $200k | $1M |

### 5.3 三层漂移清单（调研方需知的事实）

1. **文案 ↔ 代码漂移**：Billing 页 Starter 仍写「每月挽回量 $10k 上限」，但代码门禁轴已改为开票额 $40k/$200k/$1M，且文案未展示 Growth 实际门禁的 4 项能力（通知/放权/多联系人/白标域名）。用户看到的 Growth 价值差远小于代码真值。
2. **代码 ↔ 实现漂移**：门禁函数已写好并有单测，但未在业务路由接线——当前所有功能对所有档位实际可用；「优先支持」「审计报告品牌定制」无任何代码支撑。
3. **免费档工程工件**：`FREE_TIER` 默认给新用户 Growth 级全功能、无限上限、不展示在 Billing 页、无试用/转化机制——新真实用户=无限白嫖。

### 5.4 设计意图（供调研方理解背景）

- 分档轴选开票额而非挽回量：行业主轴（Chaser 按营业额、Upflow 按开票额），挽回量上限无先例且有逆向激励（帮客户挽回越多越早被锁）。
- 价格从 $29/$79/$199 上调：$29 低于所有 AR 竞品价格带（Chaser ~$259 起），「玩具」信号反降转化。
- 审批队列 + CSV 移入 Starter：审批是信任入口不该是付费墙（V1.1 修正）。
- **以上均为待市场验证的假设，数字是占位符。**

---

## 6. 已知缺陷与未决问题清单（调研靶子汇总）

| # | 问题 | 当前状态 |
| --- | --- | --- |
| 1 | 免费档/试用机制缺失，新用户无限白嫖 | 工程工件，非产品决策 |
| 2 | Growth 价值差传达断裂（文案缺 4 项真门禁） | 未修 |
| 3 | Scale 两项功能无代码支撑且描述抽象 | 未修 |
| 4 | 冷启动空窗：连接后无失败支付则看不到价值 | 仅 mock 模拟按钮 |
| 5 | Telegram 在美国 SMB 的渗透率存疑（vs SMS/WhatsApp） | 已实现 Telegram，其余未做 |
| 6 | invoice_unpaid 全审批 = 摩擦；队列堆积引擎停摆感 | 渐进放权缓解但默认值未验证 |
| 7 | Stripe-only 集成的天花板（QuickBooks/Xero 时机） | 未做 |
| 8 | 价格点与开票额三档边界均为占位假设 | 待访谈校准 |
| 9 | 引擎安静期（无失败支付时）留存钩子缺失 | 未做 |
| 10 | 门禁未接线：三档功能区分对用户实际不生效 | gating.ts 已建未接 |

---

## 7. 技术架构摘要（供理解实现边界）

- Next.js 15.5.28（App Router + Turbopack）+ React 19 + Tailwind v4 + shadcn 语义令牌；Auth.js v5 Credentials；Drizzle ORM + **PGlite（内嵌 Postgres WASM，本地零配置；上线切 Neon，schema 不变）**；13 张表 + V1.1 增量迁移（`invoices.promised_payment_date`、`notification_channels`、`billing_contacts`）。
- 混合数据层：`STRIPE_MODE=mock|live` 切换；mock 实现完整业务逻辑（outbox、模拟事件走真实代码路径）；live 实现 Stripe SDK + Resend + Telegram Bot API。
- 测试基线：tsc 零错误，42/42 单测（Vitest，6 文件：classify/crypto/csv/engine/gating/i18n）。
- 双语 EN/zh 全量 i18n + 字典奇偶测试。
- P1 未实现（占位）：Slack 通知、AI 起草、优先级清单、门禁接线、QuickBooks、白标域名、API。

---

## 8. 当前开发状态

- 4 个 V1.1 提交（`587c44a` → `fd882ab`），全部本地未 push。
- Phase A 信任修复 / Phase C 痛点功能 / Phase D 定价 / Phase E + 审查项 均已落地。
- 未做（需外部条件）：Live Stripe 联调、Neon 部署、SPF-DKIM 域名配置、真实账号测试。
- 明确排除（证据弱/复杂度高）：QuickBooks 对接、滞纳金、多 org。
