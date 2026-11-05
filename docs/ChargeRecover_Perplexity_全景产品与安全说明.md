# ChargeRecover 当前产品、前端 Demo、后端架构与商业逻辑全景说明

> 文档版本：Perplexity Research Input v2  
> 生成日期：2026-10-23  
> 代码目录：`C:\Users\Stell\Desktop\Project\ChargeRecover\charget`  
> 文档用途：上传给 Perplexity，作为研究“首屏转化与商业级前端”以及“公网安全与攻击面”的完整事实底座。  
> 事实原则：本文区分“已实现并验证”“代码路径存在但未完成 live 联调”“当前不提供或仍有风险”。不要把本文中的路线图能力当成现有套餐权益。

---

## 0. 一页结论

ChargeRecover 当前是一个面向使用 Stripe 的 B2B 商家的**失败付款恢复与应收账款催收工作台**。

它围绕一条清晰的业务链工作：

```text
Stripe 只读连接
  → 同步发票、客户和失败付款
  → 将失败分类为 soft / expired / hard / invoice_unpaid
  → 按失败类别和逾期天数匹配催收规则
  → 默认进入人工审批
  → 审批后发送品牌化邮件
  → 根据付款、争议、作废、退订、承诺付款日和频率上限控制发送
  → 将回款归因为 Stripe 自动挽回或本团队跟进挽回
  → 14 天试用结束后转只读，付费解锁持续发送能力
```

当前产品的主要差异化不是“自动发更多邮件”，而是：

1. **审批优先**：客户触达默认需要人工确认。
2. **失败原因驱动**：不同 decline code 使用不同节奏、语气和 CTA。
3. **可解释归因**：区分 Stripe 自动重试与本团队跟进。
4. **只读接入**：不移动资金，不修改发票。
5. **可暂停、可审计**：已付、作废、争议、退订、承诺付款日、频率上限都会影响发送。

当前阶段的准确定位是：

> **本地可审核、mock 全链路可操作、live 接入代码已具备、但尚未完成真实 Stripe/Resend 联调和生产基础设施验收的商业化前产品。**

它目前**不是**：

- 完整开票系统；
- 支付处理器；
- 会计系统；
- 已通过真实公网安全验收的 SaaS；
- 已经验证过大型客户并发与生产数据库的版本；
- 一个应当直接部署到公网的 PGlite 应用。

---

## 1. 产品定位与目标用户

### 1.1 一句话定位

ChargeRecover 是一个 **Stripe 原生的应收催收与失败付款恢复运营台**，帮助 B2B 财务团队判断“哪笔钱卡住了、为什么卡住、下一步做什么、最后是谁追回来的”。

### 1.2 目标客户

当前产品叙事面向：

- 美国市场使用 Stripe 的 B2B SaaS；
- 代理机构、咨询公司、服务型企业；
- 月均开票规模约 `$40k–$200k` 的中小团队；
- 财务/运营团队只有 1–3 人；
- 创始人或财务负责人仍需要亲自处理催收；
- 希望提高回款效率，但不希望完全把客户关系交给自动机器人；
- 想知道哪些回款来自 Stripe 自动重试，哪些来自团队跟进。

它不是为拥有复杂多组织、多币种、多法人、应收 ERP 和高频企业审批流程的大型企业设计的。

### 1.3 核心痛点

| 用户痛点 | 当前产品回应 |
|---|---|
| Stripe 只告诉团队“付款失败”，不告诉团队下一步怎么处理 | 将 decline code 映射为四类失败，并匹配不同跟进策略 |
| 财务不知道先处理哪笔款项 | 展示待回款、逾期、账龄和最近催收活动 |
| 自动催收可能破坏客户关系 | 默认进入审批队列；自动发送必须满足证据门槛 |
| 客户已付款、争议中或已退订却仍可能被催 | 发送前检查 invoice 状态、争议、unsubscribe、承诺付款日和 24 小时频率 |
| 无法解释 ROI | 将 Stripe 自动挽回和 `our_flow` 跟进挽回分开统计 |
| 未接入 Stripe 前看不到价值 | 提供匿名 Demo 健康检查，并使用内置演示数据生成报告 |
| 不愿意在试用前绑卡 | 14 天试用不要求信用卡 |

### 1.4 产品边界

当前真实数据源只有 Stripe。

当前客户触达主通道是邮件。

Telegram 是**内部通知通道**，不是客户催收通道。WhatsApp、Slack、AI 起草、API、QuickBooks、Xero 和自定义发件域尚未实现，不能作为当前套餐权益出售。

---

## 2. 商业逻辑与套餐

### 2.1 商业闭环

```text
公开首页/SEO/内容
  → 免费健康检查
  → 30 天有效的聚合报告
  → 注册
  → 14 天完整试用
  → 连接 Stripe（或本地 mock 连接）
  → 同步数据
  → 运行催收周期
  → 审批邮件
  → 查看发件箱和回款归因
  → 试用结束
  → 只读
  → Starter / Growth 自助订阅
  → 持续使用
```

这里有两个获客入口：

1. **价值证明入口**：`/audit` 免费健康检查；
2. **直接注册入口**：`/signup` 14 天试用。

当前首页的主 CTA 是健康检查，而不是直接注册。产品希望用户先看到“逾期总额、账龄、失败付款和 Stripe 自动挽回比例”，再进入试用。

### 2.2 套餐事实

套餐代码在 `src/lib/plans/gating.ts`。

| 状态/套餐 | 价格 | 月均开票额 | 规则 | 主要能力 |
|---|---:|---:|---|---|
| Trial | `$0` | 不限 | 不限 | 14 天，功能等同 Growth，无需信用卡 |
| Starter | `$49/月` | `$40k` | 每类最多 4 条 | 基础账单联系人抄送、审批、CSV、导入、通知、渐进放权 |
| Growth | `$119/月` | `$200k` | 不限 | 多账单联系人/额外收件人路由，其余核心能力同 Starter |
| Scale | Contact Sales | 定制 | 不限 | 销售主导，不自助定价，不公开固定价格 |
| Read-only | `$0` | 0 | 0 | 只能看 Dashboard、历史数据和报告，不能发送/编辑/导出 |

14 天 Trial 的功能等级是 Growth，不是 Starter。

### 2.3 当前定价与权益的真实差异

Starter 和 Growth 的实际差异主要是：

1. **开票规模上限**：`$40k` vs `$200k`；
2. **规则数量**：每类 4 条 vs 不限；
3. **收件人路由**：一个基础账单联系人 vs 多个账单联系人/额外邮箱。

“高级路由”当前不是项目/角色级别的结构化路由，而是：

- Growth 可以使用更多已存账单联系人；
- 规则里的额外邮箱可以参与实际发送；
- Starter 只允许有限的额外收件人。

Scale 当前没有实现：

- API；
- SLA；
- 自定义发件域；
- 白标报告；
- 专属支持；
- Slack/AI；
- 多组织协作。

因此 Scale 只适合作为 Contact Sales 的定制合同入口，不能把它当成已经完成的自助套餐。

### 2.4 价格计算口径

套餐用量按最近 90 天创建发票的 `amountDue` 总和除以 3，折算月均开票额。

当前实现存在一个需要 Perplexity 重点研究的商业问题：

- `amountDue` 是当前应付金额，不一定是发票原始开票额；
- 已支付发票在 Stripe 数据中的 `amountDue` 可能变化；
- 当前汇总没有处理多币种换算；
- Dashboard 和审计最终统一用 USD 格式化。

这会直接影响：

- 套餐升级触发是否公平；
- 多币种客户的体验；
- ROI 和审计总额是否可信。

### 2.5 商业叙事中的 ROI

首页 ROI 计算器让用户输入：

- 每月失败付款金额；
- 增量回款假设百分比。

它计算：

- 预计每月挽回金额；
- 年化影响；
- 相对 Growth 年费的倍数。

该计算是浏览器端示意工具，不是财务预测，也不包含 Stripe 手续费。当前硬编码使用 Growth 的 `$119 × 12` 作为对比成本，没有根据用户实际套餐变化。

---

## 3. 完整用户路径

### 3.1 匿名访客路径

```text
首页
  → /audit
  → 使用内置 Demo 数据运行健康检查
  → 生成 /audit/report/[token]
  → 查看聚合逾期、账龄、失败付款、Stripe 自动挽回比例
  → 当前报告底部 CTA 指向 /login
```

报告 token 是随机 UUID 字符串，30 天过期，禁止搜索引擎索引，使用 `no-referrer`，页面动态渲染且 `force-no-store`。

当前报告 CTA 指向登录，而不是注册/试用。这是已知转化断点，Perplexity 应重点研究“报告后下一步应该是 Start trial、Connect Stripe、Book demo 还是二者并存”。

### 3.2 注册与试用路径

```text
/signup
  → 输入邮箱、密码、品牌、开票规模、开票平台
  → 创建 users 行
  → 创建 orgs 行
  → 创建 plans_billing trial 行
  → 创建 disconnected Stripe 连接占位
  → 写入默认催收规则
  → 自动登录
  → /dashboard
```

注册当前没有：

- 邮箱验证；
- 确认密码；
- Terms/Privacy 勾选；
- 注册 IP 限流；
- 多组织邀请；
- 团队角色。

开票平台选项包含 QuickBooks、Xero 和 Other，但真实连接只支持 Stripe。这是线索采集和产品预期之间需要明确的边界。

### 3.3 连接 Stripe 路径

#### Mock 模式

```text
Settings
  → Connect Stripe (simulated)
  → 更新连接为 active
  → reconcile 内置演示发票
  → 生成健康报告
  → 返回 Dashboard
```

Mock 只允许在非 production、`STRIPE_MODE=mock` 的本地环境使用。

#### Live 模式

```text
Settings
  → /api/stripe/oauth/start
  → Stripe Connect OAuth read_only
  → /api/stripe/oauth/callback
  → 校验 state
  → 交换 access token
  → AES-256-GCM 加密存储
  → reconcile 当前 open invoices
  → 生成健康报告
  → Connect Webhook 接收后续事件
```

平台订阅事件使用另一个 Webhook endpoint 和另一个 secret。

真实 Stripe OAuth、Checkout、Portal 和 Webhook 尚未在当前环境完成真实账户联调。

### 3.4 催收路径

```text
发票 open
  → 生成 dunning event
  → 默认 awaiting_approval
  → 审批
  → 发送前暂停检查
  → 客户邮件 outbox
  → 事件 sent
  → Stripe 后续 paid/void/dispute 事件更新发票
  → 归因 stripe_auto 或 our_flow
```

手动操作路径：

```text
Overview → Run dunning cycle
  → Approvals → Approve / Hold / Skip / Batch approve
  → Outbox → 查看已发送邮件
```

### 3.5 过期与付费路径

```text
active trial
  → trialEndsAt 到期
  → 解析为 read_only
  → Billing
  → Starter 或 Growth Checkout
  → Stripe Webhook 更新 plans_billing
  → active paid tier
  → canceled 回 read_only
```

只读状态保留 Dashboard、发票历史和历史报告，理论上不能审批、发送、修改规则、通知、导入或导出。

注意：当前只读状态主要在 server action 层拦截，页面仍可能显示表单和按钮；用户可能经历“填写后点击才被跳转”的体验。这是 UX 安全边界问题，不是授权绕过，因为服务端仍会拒绝。

---

## 4. 前端页面清单与首屏呈现

### 4.1 首页 `/`

首页是当前最重要的商业门面，页面顺序为：

1. 固定导航；
2. Hero 区；
3. 集成/信任条；
4. 六个功能卡；
5. 三场景交互 Demo；
6. 三步工作流；
7. 安全/租户/审批区；
8. 设计原则“防止什么”；
9. ROI 计算器；
10. FAQ；
11. 底部 CTA；
12. 页脚。

#### 首屏实际内容

桌面端 Hero 第一屏包含：

- 左侧 Badge：`v1.2 · Approval-first recovery for Stripe`；
- 主标题：`Recover failed payments before they become bad debt.`；
- 副标题：Stripe、decline 解释、approval-first、email + Telegram；
- 主 CTA：`Run a free health check`；
- 次 CTA：`See how it works`；
- 证明条：read-only Stripe、no card、5 minutes；
- 右侧静态 Dashboard 预览；
- 预览中有 Outstanding、Overdue、Recovered、Acme Systems、Northstar Labs、Vertex Studio 等模拟数据。

#### 当前首屏风险

1. **Hero 内容依赖 `Reveal` 客户端显示。** `Reveal` 初始为 `opacity-0`，通过 IntersectionObserver/hydration 后变为可见。网络慢、JS 加载失败、hydration 延迟或爬虫只读取 HTML 时，用户可能先看到空白首屏。
2. **Hero 右侧是静态预览，不是可操作产品。** 交互 Demo 位于页面中下部且 `ssr: false` 动态加载。
3. **版本号仍是 `v1.2`**，但当前代码和产品文档已经进入 V1.3 语境，内容治理不一致。
4. **Telegram 叙事容易被误解。** Hero 写 “follow-ups across email and Telegram”，指标写 “2 delivery channels”，但实际 Telegram 只用于内部提醒，客户触达是邮件。
5. **缺少直接打开完整 Demo 的强 CTA。** 次 CTA 只是锚点滚动到页内 Demo，底部 `Open dashboard` 进入 `/login`，新用户还需要理解 Demo 账号。
6. **多种 CTA 竞争**：免费审计、See how it works、Start free、Open dashboard 同时存在，首屏没有唯一的“下一步”。

#### 首页商业表达较好的部分

- 有具体的四类失败和 Day 0–30 节奏；
- 有“审批优先”与“人工控制”的差异化；
- 有可解释归因；
- 有 FAQ；
- 不伪造客户证言；
- 有 JSON-LD FAQ 结构化数据；
- 有 Open Graph 和 Twitter Card；
- 明暗主题和语义色系统完整。

### 4.2 交互式 Demo

首页 Demo 是纯客户端 reducer，不调用真实后端：

```text
Triage
  → 选中 Acme Systems / Northstar Labs / Vertex Studio / Lumen Works
  → 查看 decline code、分类、建议动作
Cadence
  → 按失败类别切换节奏
  → 切换语气
  → 查看邮件预览
Approval
  → 批准或跳过模拟发票
  → recoveredCents 增加
  → 显示归因
```

它是产品逻辑演示，不是真实数据的 sandbox。

移动端 Demo 目前退化为静态卡片，实际三场景交互只在 `lg` 以上显示。Perplexity 可以重点研究：移动用户是否应该看到可操作的简化 Demo，还是更适合一个“3 步可点击流程”。

### 4.3 定价页 `/pricing`

包含：

- 14 天试用、无需信用卡；
- 月付；
- 年付路线图；
- 按开票规模推荐套餐；
- 三档卡片；
- 功能对比表；
- FAQ；
- 免费健康检查 CTA。

当前问题：

- `Start 14-day trial` 链接统一指向 `/signup`，没有携带 Starter/Growth 选择；
- 注册页没有读取 plan intent；
- 注册后不会直接进入所选套餐的 Checkout；
- Scale 只有 mailto，没有正式销售表单；
- 用量口径是 `amountDue`，多币种没有处理。

### 4.4 免费健康检查 `/audit`

页面左侧解释：

- 2 分钟；
- 无需 Stripe key 的 Demo；
- 账龄；
- Stripe auto-retry ratio；
- 可分享报告。

右侧为运行卡片，mock 环境显示 Demo 按钮；live 环境才显示真实 Stripe OAuth。

报告展示：

- 当前逾期金额；
- 总待回款；
- 扫描发票数；
- Stripe 自动挽回比例；
- 0–30 / 31–60 / 61+ 账龄；
- 失败付款数；
- 已解决失败数；
- Stripe 自动 vs 我方跟进。

### 4.5 登录 `/login`

- 邮箱密码登录；
- 忘记密码；
- 本地 mock 环境的一键 Demo；
- Demo 按钮仅在允许的本地环境显示；
- 无邮箱验证、MFA、SSO。

### 4.6 Dashboard 外壳

桌面端：

- 深色侧栏；
- 7 个导航项：
  - Overview；
  - Invoices；
  - Approvals；
  - Rules；
  - Settings；
  - Billing；
  - Outbox；
- 底部语言、主题、邮箱、退出。

移动端：

- 顶部品牌；
- 横向滚动导航；
- 主题和语言按钮。

当前 `Backfill` 页面不在主导航中，用户离开后不容易再次进入。

### 4.7 Overview `/dashboard`

当前展示：

1. 四个 KPI：
   - Outstanding；
   - Overdue；
   - Recovered · Stripe auto；
   - Recovered · our follow-up；
2. 三色账龄柱状图；
3. Recovery attribution 比例；
4. 最终提醒后的电话跟进清单；
5. 最近催收活动；
6. Developer Controls（仅本地 mock）；
7. Outbox 数量。

数据范围没有在页面上明确标注“90 天/全部历史/本月”。`Recovered` 显示的是失败记录数量，不是美元金额，容易被用户误读。

### 4.8 Invoices `/dashboard/invoices`

功能：

- 按 open/paid/void/uncollectible 筛选；
- 显示客户、金额、到期日、逾期天数、状态和 Stripe 链接；
- CSV 导出；
- 空态引导连接/导入。

当前查询使用 `.limit(100)`，没有真正分页、总数和下一页。CSV 导出则不限制行数，可能出现“页面只显示 100 张、导出包含全部记录”的不一致。

### 4.9 Approvals `/dashboard/approvals`

功能：

- awaiting_approval 和 pending 混在同一队列；
- 单条 Approve、Hold 7d、Skip；
- 按语气批量批准；
- 显示客户、金额、规则、语气、逾期天数、状态；
- 7 天未处理自动跳过。

当前问题：

- 没有分页，`.limit(50)`；
- pending 自动发送事件也会显示 Approve，但底层期望状态是 awaiting_approval，点击可能不发送；
- 批量批准只显示数量，不显示金额/风险范围；
- 只读状态仍可能显示操作按钮，server action 才拦截。

### 4.10 Rules `/dashboard/rules`

功能：

- 四类规则分组；
- 编辑语气、收件人、启用状态；
- 新建自定义节点（0–180 天）；
- 按失败类别展示发送/归因数量；
- 自动放权门槛：5 次 sent + 1 次 `our_flow`；
- Starter 每类最多 4 条，Growth/Scale 不限。

当前问题：

- 页面未展示当前规则配额；
- 收件人是逗号分隔自由文本，不是结构化联系人；
- 页面仍有一些硬编码英文；
- 历史导入未确认不会催收，但此关键安全条件不在规则页显著提示；
- 普通表单不能改变审批状态，审批状态通过独立证据门槛控制。

### 4.11 Settings `/dashboard/settings`

功能：

- 品牌名；
- Reply-To；
- 历史导入；
- Stripe 连接状态；
- Webhook 地址；
- 通知渠道。

当前限制：

- 通知渠道只能新增，不能查看、停用、删除或测试；
- 没有测试邮件；
- Reply-To 没有严格服务端格式和长度验证；
- 只读用户仍可能看到组织表单。

### 4.12 Billing `/dashboard/billing`

功能：

- 当前套餐；
- 试用剩余天数；
- Starter/Growth 模拟或真实订阅；
- 已有 Stripe subscription 的用户进入 Portal；
- Scale 联系销售；
- 当前计划、推荐标记、功能列表。

当前 checkout 问题：

- UI 的 server action 会阻止已有 subscription 重复 Checkout；
- 旧的 `/api/stripe/checkout` 路由没有同样的重复订阅检查；
- billing 自身没有账单历史、支付方式、发票下载；
- `currentPeriodEnd` 不参与权益判断；
- `past_due` 目前不是有限宽限期，而是继续获得付费权益；
- 从 `/pricing` 进入时没有套餐意图。

### 4.13 Outbox `/dashboard/outbox`

功能：

- 按组织隔离；
- 收件人、主题、发送时间、状态；
- HTML 邮件预览；
- 最近 100 条；
- 空态说明。

安全上需要特别关注：

- 邮件预览使用 `dangerouslySetInnerHTML`；
- 当前 dunning 模板已做 HTML 转义，但 outbox 没有统一的二次 sanitizer；
- 通知邮件 body 也没有统一 escape；
- 页面 HTML 固定白底，和全局主题不同，应明确是“邮件预览”而非主题失效。

### 4.14 Backfill `/dashboard/backfill`

功能：

- 展示近 90 天导入的 open invoices；
- 按 0–30 / 31–60 / 61+ 天账龄桶确认；
- 确认前不会进入催收；
- 仅显示前 25 行。

该页面是激活路径的一部分，但不在主导航。

### 4.15 Docs、Playbooks、Changelog、Integrations、Partners、法律页

#### Docs

- 结构完整；
- 中英文内容基本成对；
- 文章有目录、阅读时间、上一篇/下一篇；
- 部分 UI 文案硬编码英文。

#### Playbooks

- 内容营销闭环；
- 当前缺少作者、引用、数据来源和真实案例；
- “Field-tested”表述需要证据支撑。

#### Changelog

- 有版本时间线；
- 最新仍是 v1.2.0；
- 当前 V1.3 变更没有统一进入 changelog。

#### Integrations

- Stripe、Resend、Telegram、WhatsApp、Slack、API；
- 路线图标示相对清楚；
- 但真实 Stripe/Resend live 尚未验收，Available 标签需要降级为“local/mock verified”或“live pending”。

#### Partners

- 有合作对象、权益和 mailto；
- 页面中的四个虚线框不是实际表单；
- 合作权益中有部分属于未来计划，不应形成已实现承诺。

#### 法律页

- Privacy、Terms、DPA 都有；
- 当前公开声明仍是待法务审查模板；
- 公网上线前不能保留“模板/待审查”的公开表达。

---

## 5. 第一秒抓重点：当前事实与 Perplexity 应研究的问题

### 5.1 首秒可见信息

如果页面完整加载，用户在桌面首屏应按以下顺序理解：

1. ChargeRecover 是什么类别：Stripe 回款；
2. 解决什么问题：失败付款变成坏账；
3. 核心控制：approval-first；
4. 下一步：免费健康检查；
5. 产品长什么样：右侧工作台预览。

但实际体验中，首屏可能被以下因素削弱：

- `Reveal` 初始 opacity 0；
- 19 个 Reveal 客户端边界；
- 右侧为静态视觉，不是立即可交互 Demo；
- 多个 CTA 竞争；
- Telegram 叙事与实际内部通知能力不一致；
- 首屏没有直接展示金额、客户、规则、审批的完整可操作证明。

### 5.2 Perplexity 应重点研究的首屏问题

请 Perplexity 基于 B2B SaaS、Fintech、财务运营工具和 Stripe 生态的成熟实践回答：

1. 首屏最重要的单一转化目标应该是什么：
   - Start free trial；
   - Run free audit；
   - Connect Stripe；
   - Open live demo；
   - Book sales；
   哪一个最适合当前“本地审核 + 未 live 联调”的阶段？
2. 首屏是否应把“逾期金额、失败原因、审批控制、ROI”做成更直接的可视化证据？
3. 右侧静态预览是否应替换成可交互的 30 秒 mini demo，或使用真实产品截图/录屏？
4. 首屏是否需要明确写出“只看数据、不动钱、默认人工审批”作为信任基线？
5. 免费审计报告后应该进入注册、Demo、连接 Stripe，还是邮件预约？
6. 定价页选择 Starter/Growth 后，注册/试用/Checkout 的上下文应当如何保持？
7. 对第一次访问的财务负责人，什么信息应该在 1 秒内出现，什么应该延后到第二屏？

### 5.3 可量化指标建议

当前代码没有埋点系统。下一阶段如果要研究首屏，至少需要定义：

- LCP；
- CLS；
- INP；
- hero CTA click-through rate；
- audit start rate；
- audit completion rate；
- report-to-signup conversion；
- signup-to-Stripe-connect conversion；
- connect-to-first-dunning-cycle activation；
- approval-to-send completion；
- trial-to-paid conversion；
- Starter/Growth upgrade rate；
- outbox failure rate；
- unsubscribe/complaint rate。

当前没有 PostHog、Sentry、GA、Lighthouse CI 或自建 analytics。

---

## 6. 设计系统、i18n、主题与可访问性

### 6.1 设计系统

技术栈：

- Next.js 15.5.28；
- React 19；
- App Router；
- Tailwind CSS v4；
- CSS 变量语义令牌；
- `class-variance-authority`；
- Lucide 图标；
- Recharts。

核心 token：

- `background / foreground`；
- `card / card-foreground`；
- `popover / popover-foreground`；
- `primary / primary-foreground`；
- `muted / muted-foreground`；
- `accent / accent-foreground`；
- `destructive`；
- `success`；
- `warning`；
- `border`；
- `ring`；
- `sidebar-*`；
- `chart-1/2/3`。

当前已修复图表 Tooltip 和 hover cursor 的 CSS 变量问题：不能写 `hsl(var(--popover))`，因为 token 本身已经是完整的 `hsl(...)`。

### 6.2 主题

- 单页面内通过 `.dark` 类切换；
- 首次绘制前由 `THEME_SCRIPT` 读取 localStorage；
- 存储键为 `cr-theme`；
- 默认浅色；
- 支持 reduced motion。

当前没有提供“系统跟随”独立开关，只使用用户选择或浅色 fallback。

### 6.3 i18n

- 默认英文；
- 项目专属 Cookie 为 `cr_lang`；
- 切换到中文会写 `cr_lang=zh`；
- 语言切换不改变 URL；
- 因此分享链接、SEO、metadata 和 `alternates.languages` 不能稳定区分英文/中文；
- 多个页面存在硬编码英文；
- 中文 metadata 没有完全本地化。

成熟商业站通常需要：

- `/en/...` 与 `/zh/...` 路由；
- 或是基于域名/路径的 locale；
- `hreflang`；
- 语言化 metadata；
- canonical 与分享链接保留语言。

### 6.4 可访问性

已有：

- Skip link；
- focus-visible ring；
- theme `aria-label` 与 `aria-pressed`；
- language listbox 基本角色；
- reduced motion；
- 大部分按钮有文本。

缺口：

- 语言下拉没有方向键和焦点管理；
- Demo 场景按钮不是标准 tab 语义；
- 登录/注册错误没有 `role="alert"` 或 `aria-live`；
- 移动菜单没有焦点陷阱；
- Demo 和 Hero 预览大量 8–10px 小字；
- 一些表格在移动端依赖横向滚动。

---

## 7. 后端架构总览

### 7.1 技术栈

| 层 | 当前实现 |
|---|---|
| Web | Next.js App Router |
| Server | Server Components + Server Actions |
| DB | Drizzle ORM + PGlite |
| Auth | Auth.js v5 Credentials + JWT |
| Payments | Stripe SDK |
| Mail | Resend live / mock outbox |
| Notifications | Telegram Bot API |
| Charts | Recharts |
| Tests | Vitest |
| Deployment | 未完成生产部署 |

### 7.2 数据模型

当前 schema 有 18 张表：

1. `users`
2. `accounts`
3. `sessions`
4. `verification_tokens`
5. `orgs`
6. `stripe_connections`
7. `customers`
8. `invoices`
9. `payment_failures`
10. `dunning_rules`
11. `dunning_events`
12. `suppression_list`
13. `plans_billing`
14. `audit_reports`
15. `notification_channels`
16. `stripe_events`
17. `email_outbox`
18. `call_outcomes`

逻辑关系：

```text
users
  → orgs
  → stripe_connections
  → customers
  → invoices
  → payment_failures
  → dunning_rules
  → dunning_events
  → email_outbox
  → suppression_list
  → call_outcomes

users
  → plans_billing

org → audit_reports
org → notification_channels
stripe_events → Webhook 幂等
```

当前 schema 中有：

- `users.email` 唯一；
- `customers(connection_id, stripe_customer_id)` 唯一；
- `dunning_rules(org_id, category, offset_days)` 唯一；
- `invoices.stripe_invoice_id` 唯一；
- `stripe_events.event_id` 唯一；
- `audit_reports.token` 唯一。

当前 schema **没有外键约束**，也缺少：

- `orgs.owner_user_id` 唯一；
- `stripe_connections.org_id` 唯一；
- `plans_billing.user_id` 唯一；
- `dunning_events(invoice_id, rule_id)` 唯一；
- `suppression_list(org_id, email)` 唯一；
- `notification_channels(org_id, channel, target)` 唯一；
- `verification_tokens.identifier` 唯一；
- email outbox 独立 idempotency key；
- outbox error / delivered / bounced 状态。

这意味着公网高并发前必须重新设计数据库层，不能把当前 PGlite 结构直接当成生产数据库。

### 7.3 关键路由

| 路由 | 作用 | 当前边界 |
|---|---|---|
| `/` | 商业首页 | 动态读取语言 Cookie |
| `/pricing` | 定价与套餐 | 选择套餐意图未传到注册 |
| `/audit` | 匿名健康检查 | Demo 数据，无登录门槛 |
| `/audit/report/[token]` | 公开报告 | 30 天过期、noindex、no-referrer |
| `/login` | 登录 | Credentials；本地 Demo |
| `/signup` | 注册 | 创建 trial、org、默认规则 |
| `/dashboard` | Overview | 需 session |
| `/dashboard/invoices` | 发票列表 | 需 session + org 过滤 |
| `/dashboard/approvals` | 审批 | 需 session + org 过滤 |
| `/dashboard/rules` | 规则 | 需 session + 权益 |
| `/dashboard/settings` | 连接/品牌/通知 | 需 session |
| `/dashboard/billing` | 套餐 | 需 session |
| `/dashboard/outbox` | 邮件历史 | 需 session |
| `/dashboard/backfill` | 历史导入确认 | 需 session，导航中缺失 |
| `/api/stripe/oauth/start` | Connect OAuth | live 模式 |
| `/api/stripe/oauth/callback` | OAuth 回调 | state 校验 |
| `/api/webhooks/stripe/connect` | Connect 事件 | 签名、event.account |
| `/api/webhooks/stripe/platform` | 订阅事件 | 独立 secret |
| `/api/stripe/checkout` | 旧 Checkout API | 缺重复订阅检查 |
| `/api/stripe/portal` | Billing Portal | 需 subscription id |
| `/api/cron/dunning` | 催收 Cron | Bearer secret |
| `/api/cron/reconcile` | 每日对账 | Bearer secret |
| `/api/cron/audit-cleanup` | 报告清理 | Bearer secret |
| `/api/invoices/export` | CSV | org + entitlement |
| `/api/unsubscribe/[token]` | 退订确认/写入 | GET 确认、POST 写入 |

---

## 8. 催收状态机与安全规则

### 8.1 dunning event 状态

```text
awaiting_approval
  → sent
  → paused
  → skipped

pending
  → sent
  → paused
  → skipped
```

暂停条件：

1. suppression_list 命中；
2. invoice 不是 open；
3. disputeOpen 为 true；
4. 未来承诺付款日；
5. 24 小时内发送达到 5 封；
6. 历史导入未确认。

暂停不是永久终态，下一轮会重新评估并可能回到 pending。

### 8.2 默认规则

| 分类 | 默认天数 | 审批 |
|---|---|---|
| invoice_unpaid | 0 / 7 / 14 / 30 | 全部需要 |
| soft | 0 / 3 / 7 | 全部需要 |
| expired | 0 / 3 / 7 | 全部需要 |
| hard | 0 | 需要 |

当前可以新增 0–180 天的自定义节点。

### 8.3 渐进自动放权

代码门槛：

```text
至少 5 个 sent event
并且至少 1 个 payment failure resolution = our_flow
```

普通规则保存表单不能直接改变 `requireApproval`；自动放权由独立 action 检查证据。

这是产品的重要差异化控制，但也带来一个实际商业问题：

- 若客户数量少或回款周期长，达到 5 sent + 1 our_flow 可能非常慢；
- Growth 的自动发送价值可能被门槛压低；
- Perplexity 需要评估这一门槛是否应按照客户数、金额、历史人工审批比例或时间窗口分层。

---

## 9. 邮件、退订和投递事实

### 9.1 邮件模板

邮件包含：

- 品牌名；
- 客户名；
- 发票号；
- 金额；
- 到期日；
- 分类；
- 付款链接；
- 退订链接；
- Reply-To。

品牌、客户名、发票号、链接经过 HTML escape。

### 9.2 Mock

- 不调用 Resend；
- 写入 `email_outbox`；
- 状态直接变为 `sent`；
- Dashboard 可预览 HTML。

### 9.3 Live

- 写入 outbox `sending`；
- 调用 Resend；
- API 成功返回后标 `sent`；
- API 失败标 `failed`；
- 向 Resend 传 idempotency key；
- production/live 未设置 `RESEND_MODE=live` 时 fail closed。

当前 live 的 `sent` 只代表 Resend 接受请求，不代表最终 delivered。尚无：

- bounce webhook；
- complaint webhook；
- delivered 状态；
- outbox error 字段；
- per-recipient delivery 子表。

### 9.4 退订

- GET 只展示确认页；
- POST 才写入 suppression_list；
- token 有 HMAC、exp、type；
- 180 天有效期；
- 退订页有 no-store 和 HTML escape。

但多收件人邮件有一个当前设计缺口：同一封邮件发送给主客户和 billing contact 时，模板中的 unsubscribe token 按主客户生成；额外联系人点击退订，实际抑制的可能是主客户邮箱，而不是联系人自己的邮箱。

---

## 10. Webhook、订阅和归因

### 10.1 Connect Webhook

- 使用 `STRIPE_CONNECT_WEBHOOK_SECRET`；
- 校验 Stripe 签名；
- 事件必须有 `event.account`；
- `event.account` 必须和本地连接的 Stripe account 完全一致；
- 拒绝 `customer.subscription.*`；
- 平台订阅事件走独立 endpoint。

### 10.2 平台 Webhook

- 使用 `STRIPE_WEBHOOK_SECRET`；
- 只接受订阅事件；
- 根据 `metadata.userId` 或 subscription id 找 billing row；
- 未知 price ID 不授予套餐；
- `scale` 不属于自助 Checkout。

当前条件性风险：平台 endpoint 没有拒绝“带 `event.account` 的事件”。如果运维误把 connected-account 订阅事件投到 platform endpoint，事件中的 metadata 理论上可能指向其他用户，必须在生产加固中增加 account 为空检查。

### 10.3 归因

```text
invoice.paid
  → 查 14 天内是否有 sent dunning event
  → 有：our_flow
  → 无：stripe_auto
  → 更新 unresolved payment failure
  → 停止 pending/awaiting/paused 事件
```

归因是时间窗口近似，不是严格因果实验。

---

## 11. 公开审计与数据最小化

### 11.1 匿名 Demo

- 不需要登录；
- 读取内置 Demo org；
- 生成 30 天随机 token；
- 报告只展示聚合指标；
- 不显示客户姓名和发票明细。

### 11.2 匿名 Stripe OAuth

live 模式可以只读连接 Stripe：

1. 生成随机 state；
2. cookie 存 state；
3. 用户完成 Stripe OAuth；
4. callback 校验 state；
5. 创建临时 ghost user/org/connection；
6. reconcile；
7. 计算 summary；
8. 生成报告；
9. finally 删除 ghost 客户、发票、连接、org 和 user。

当前风险：

- 没有匿名 OAuth 频率限制；
- `finally` 删除失败会留下 ghost 数据；
- 每次运行都可能创建和删除数据库记录；
- 报告生成会扫描并清理过期报告；
- 全局单桶审计限流可能让攻击者影响其他访客。

---

## 12. 当前安全控制清单

以下控制已经存在：

- scrypt + 随机盐密码哈希；
- 密码比较使用 timingSafeEqual；
- AES-256-GCM 加密 Stripe access token；
- HMAC 退订 token 和过期时间；
- Auth.js JWT session；
- Demo/mock 生产边界；
- Cron Bearer secret + timing-safe compare；
- Connect Webhook 签名；
- `event.account` 匹配；
- `event.id` 唯一幂等；
- 发票/事件/审批组织归属 helper；
- CSV 公式注入防护；
- 邮件 HTML escape；
- 退订 POST 确认；
- 报告 noindex/no-referrer；
- 退订和报告 no-store；
- 生产/live 缺少关键加密 key 时 fail closed；
- live 邮件未配置时 fail closed；
- 生产 URL fail fast。

---

## 13. 当前安全与生产化风险

以下不是 Perplexity 需要“猜测”的问题，而是当前代码中的真实风险或未完成条件。

### P0：公网阻断

| 风险 | 事实 | 影响 |
|---|---|---|
| PGlite 仍是本地文件数据库 | `src/db/index.ts` | 不适合多实例、Serverless、并发和持久化生产 |
| 组织锁/发送锁/限流是进程内 Map | `engine.ts`、`email/send.ts`、`auth-rate-limit.ts` | 多进程/重启后幂等和限流失效 |
| 空库会无条件 seed Demo org 和假 active Stripe 连接 | `db/seed.ts` | 生产空库也可能出现 Demo 数据，live reconcile 可能遍历假连接 |
| 发送事件先写 `sent` 再实际发送 | `engine.ts` | 崩溃或部分收件人失败时可能显示已发但实际未发 |
| 规则切回审批或禁用后，已存在 pending 事件未再次检查 | `engine.ts` | 可能绕过最新审批意图 |
| 密码重置 token 会进入用户可见 outbox HTML | `actions.ts`、`send.ts`、`outbox/page.tsx` | dashboard 会话若被窃取，可读取自己的 reset token |
| JWT 无 session version | `auth.ts`、`actions.ts` | 修改密码后旧 JWT 仍可继续访问 |
| 订阅生命周期不完整 | `plan.ts`、`checkout/route.ts` | `currentPeriodEnd` 不参与权益、`past_due` 无期限、旧 API 可重复 Checkout |
| 缺外键和关键唯一约束 | `schema.ts` | 可能产生重复 org、连接、billing、事件、邮件 |
| 平台 Webhook 条件性 account 隔离缺失 | `platform/route.ts`、`events.ts` | endpoint 配置错误时存在套餐篡改风险 |

### P1：高优先级

- 注册无 IP/全局限流；
- 登录限流按邮箱，可能被用于账号锁定；
- 密码重置和公开审计限流是单进程；
- 只读用户不能主动断开 Stripe；
- 多收件人退订 token 使用主客户邮箱；
- 无 CSP/HSTS/X-Frame-Options 等明确安全头；
- Outbox 和通知 body 没有统一 sanitizer；
- 公开审计全局单桶限流，匿名 OAuth 无频率限制；
- 密码重置 token 明文存数据库；
- 密码重置发送失败仍可能显示 `sent=1`；
- live reconcile 只拉 open invoices，无法靠每日对账修复 paid/void；
- Resend 没有 bounce/complaint/delivered 闭环；
- 多币种金额直接相加并显示 USD；
- 跨表注册/Webhook/审计 ghost 清理没有事务；
- Webhook 读 body 无显式大小限制；
- Telegram fetch 无 timeout；
- CSV 响应无 `cache-control: private, no-store`。

### P2：产品与工程成熟度

- `email_outbox.status` 默认 `sent`；
- notificationChannels 无唯一约束；
- suppressionList 无唯一约束；
- verificationTokens.identifier 无唯一约束；
- Approvals 混 pending 和 awaiting；
- Invoices 只有 `.limit(100)`，没有真正分页；
- Outbox 只有 `.limit(100)`；
- Backfill 只展示 25 行且无导航入口；
- Rules 没有配额计数和结构化联系人；
- Settings 不能管理/删除通知渠道；
- Partners 静态框不是表单；
- 法律页仍是待审查模板；
- README、Changelog、首页版本号仍有旧信息；
- 无 Playwright、CI、Lighthouse、Sentry/analytics；
- `pnpm audit` 在当前环境无法完成，不能声称依赖无 CVE；
- `next-auth 5.0.0-beta.32` 仍是 beta。

---

## 14. 公网上线与安全研究要求

当前代码不能直接按以下方式上线：

```text
PGlite + 单进程内存锁 + 默认 seed + 无外键 + 无 CSP
```

Perplexity 应从以下维度研究并给出优先级：

### 14.1 架构安全

- 生产数据库替换为 Neon/Postgres 后的 schema、外键、唯一约束与 RLS；
- 多实例下的 advisory lock、幂等 key、事务和 job 管理；
- Serverless 与持久 worker 的选择；
- 加密 key 轮换、Stripe token 最小权限和撤销；
- Auth.js JWT 吊销与 session version；
- Redis 限流、IP/邮箱/全局三维限流；
- 邮件发送的 per-recipient delivery 状态机；
- 平台 Webhook 与 Connect Webhook 的严格账户边界。

### 14.2 Web 安全

- OWASP ASVS / Top 10；
- CSP 与内联主题脚本；
- HSTS、X-Frame-Options、Referrer-Policy、Permissions-Policy；
- Outbox HTML 预览的 sandbox；
- CSRF / SameSite / Origin 校验；
- Webhook raw body 大小限制和超时；
- CSV 导出缓存控制；
- 公开审计、OAuth、登录、注册的 bot 与滥用防护；
- 账号枚举、密码重置、会话固定、JWT 失效；
- 邮件 header injection；
- 依赖供应链与 beta 包审查。

### 14.3 隐私与合规

- 数据最小化：是否真的需要保存 Stripe access token；
- ghost audit 数据的生命周期；
- 30 天报告 TTL；
- 账号删除；
- 数据导出；
- 邮件退订、bounce、complaint；
- DPA、Privacy、Terms、数据处理者/子处理者清单；
- 美国 B2B 营销邮件和退订要求；
- 日志中的 PII；
- 数据保留期限和备份删除。

### 14.4 产品和转化研究

- 首屏唯一 CTA 应该是什么；
- 免费审计 → 注册 → 连接 Stripe 的最短路径；
- 定价卡选择如何传到注册；
- 试用期如何展示“真实价值第一次达成”；
- 只读状态如何保留数据和升级动机；
- Starter/Growth 的差异是否应更多体现在团队协作、审批角色和运营规模；
- Telegram 是否应该被描述为内部提醒，还是增加真正客户触达；
- 移动端是否必须保留完整交互 Demo；
- 首屏静态预览与真实产品截图/录屏的取舍。

---

## 15. 当前验证证据

当前工作区最近一次实际验证：

```text
pnpm exec tsc --noEmit
  → 通过，0 错误

pnpm test
  → 15 个测试文件通过
  → 86 项测试通过

pnpm lint
  → 通过，0 error / 0 warning

pnpm build
  → 曾在沙箱外成功
  → 生成 50 个页面
```

测试覆盖：

- AES-GCM 加解密与篡改检测；
- HMAC token 签名、过期；
- 密码 hash/verify；
- 登录限流器；
- decline code 分类；
- CSV 公式注入；
- 邮件 HTML escape；
- pause/due offset；
- trial/read-only/demo/starter/growth/scale 解析；
- i18n key 对齐；
- Demo reducer；
- Stripe account 匹配；
- Cron secret 比较；
- entitlement 和 delegation。

仍未覆盖：

- 数据库集成；
- Server Action 权限；
- 跨租户端到端；
- Webhook 重放；
- 并发催收；
- Resend 部分失败；
- Stripe/Resend live；
- Playwright；
- CI；
- Lighthouse/Core Web Vitals；
- 依赖 CVE 审计。

当前浏览器可审核入口在本机环境为：

```text
http://localhost:3100
```

注意：`localhost:3000` 在当前 Windows 环境中落入系统保留端口区间，不能作为稳定固定端口；这属于本机环境限制，不是产品逻辑。

---

## 16. 建议提供给 Perplexity 的研究任务

下面这段可以作为上传本文后的直接研究指令。

### 任务 A：首屏与商业级前端

> 你是 B2B SaaS、Fintech 和 Stripe 生态的产品设计/增长研究员。请基于以上 ChargeRecover 当前实现，研究用户从网址进入后的第一秒应看到什么，才能最快理解“这是解决 Stripe 失败付款和逾期发票的回款工作台”。重点分析 Hero 标题、单一 CTA、静态预览、可交互 Demo、免费审计、社会证明、价格意图和信任信息。请比较成熟 B2B 财务 SaaS 的首屏模式，给出可执行的层级、文案、组件、交互和 A/B 测试建议。不要研究尚未实现的 AI/Slack/API 功能，不要虚构客户证言。

### 任务 B：商业级网站信息架构

> 请研究 ChargeRecover 如何从当前“完整但分散”的页面结构升级为成熟商业级网站：公开首页、Pricing、Audit、Docs、Playbooks、Changelog、Integrations、Partners、Legal、Login、Signup、Dashboard。重点关注首屏转化、审计报告后的下一步、定价到注册的套餐意图保持、试用激活、只读升级和移动端交互。请给出优先级、页面级改版建议、可衡量指标和最小可行改动。

### 任务 C：公网安全威胁模型

> 你是应用安全、SaaS 架构和金融数据安全专家。请基于以上 ChargeRecover 当前事实，完成威胁建模：资产、攻击者、信任边界、入口、横向移动、数据泄露、Stripe token、Webhook、Cron、公开审计、邮件、outbox、JWT、多租户和依赖供应链。区分已存在控制、真实风险和上线阻断项。请给出 OWASP ASVS/Top 10 映射、生产加固清单、优先级、验证方法、日志/告警要求和修复顺序。不要把 PGlite、进程内 Map、未联调 live 路径当成生产已就绪。

### 任务 D：商业与安全联合决策

> 请同时考虑商业转化和安全性，判断哪些安全措施会成为用户信任卖点，哪些会阻断首屏转化，哪些应在试用前完成但不应该出现在营销首页。最终输出一份“下一阶段最优改进路线图”，按用户影响、实施成本、上线阻断程度和安全风险排序。

---

## 17. 事实源索引

| 主题 | 主要代码/文档 |
|---|---|
| 首页首屏、section 顺序 | `src/app/page.tsx`、`src/content/home.ts` |
| 交互 Demo | `src/components/marketing/demo/*` |
| 定价与套餐 | `src/content/pricing.ts`、`src/components/marketing/pricing-calculator.tsx`、`src/lib/plans/gating.ts` |
| 公开审计 | `src/app/audit/page.tsx`、`src/app/audit/report/[token]/page.tsx`、`src/lib/audit.ts` |
| 注册登录 | `src/auth.ts`、`src/app/actions.ts`、`src/app/signup/page.tsx`、`src/app/login/page.tsx` |
| Dashboard | `src/app/dashboard/**` |
| 多租户查询 | `src/lib/org.ts`、各 dashboard page |
| 催收状态机 | `src/lib/dunning/engine.ts`、`src/lib/dunning/rules.ts` |
| 邮件 | `src/lib/email/send.ts`、`src/lib/email/templates.ts`、`src/app/dashboard/outbox/page.tsx` |
| Stripe | `src/lib/stripe/*`、`src/app/api/stripe/**` |
| Webhook | `src/app/api/webhooks/stripe/**`、`src/lib/stripe/events.ts` |
| Cron | `src/app/api/cron/**`、`src/lib/cron-auth.ts` |
| 安全 | `src/lib/crypto.ts`、`src/lib/auth-rate-limit.ts`、`next.config.ts` |
| 数据模型 | `src/db/schema.ts` |
| 环境变量 | `docs/env.md` |
| 产品说明 | `docs/产品说明_ChargeRecover.md` |
| live checklist | `docs/live-checklist.md` |

---

## 18. 最后一句给 Perplexity 的判断约束

请把 ChargeRecover 视为一个“已经完成本地商业闭环验证、但尚未完成生产级基础设施和真实支付/邮件联调的早期 B2B SaaS”，而不是一个已经上线并经过安全认证的成熟金融产品。

请优先研究：

1. 用户第一秒为什么应该相信这个产品；
2. 用户第一秒应该做什么；
3. 哪个入口最适合把免费审计转化为试用；
4. 当前哪些安全缺口必须在公网前修复；
5. 修复这些安全缺口时，哪些可以顺便转化为信任和商业差异化。
