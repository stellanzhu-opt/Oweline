# GitHub 开源参考记录（Phase 1）

> 规则：只借鉴架构模式与实现思路，不复制代码。以下仓库在实现各核心模块前作为对照基准检索与研读。

## 基准仓库与借鉴结论

| 仓库 | 借鉴模块 | 借鉴的模式 | 在本项目中的落点 |
| --- | --- | --- | --- |
| `satnaing/shadcn-admin` | Dashboard 壳与布局 | 侧边栏导航 + 顶栏状态徽章 + 卡片化页面分区；服务端组件做数据获取，客户端组件只做图表等交互 | `src/app/dashboard/layout.tsx`（含 mock/live 模式徽章）、`dashboard/page.tsx`、`components/ui.tsx`（因 shadcn CLI 网络受限，手写了同风格无 radix 依赖的原语） |
| `nextjs-forge/next-saas-stripe-starter` | Stripe Checkout / 订阅 | Checkout Session（success/cancel URL + client_reference_id）、Billing Portal 会话、价格 ID 走环境变量 | `api/stripe/checkout`、`api/stripe/portal`、`app/actions.ts#subscribeAction`（live 模式读 `STRIPE_PRICE_*`） |
| `dubinc/dub` | Drizzle schema 分层与 webhook 幂等 | schema 单文件集中 + enum + uniqueIndex 约束；webhook 事件先以 event.id 唯一键落表（insert on conflict），再处理，重复即拒绝 | `src/db/schema.ts`（13 张表）、`lib/stripe/events.ts` + `stripe_events` 表（重复 event 返回 `duplicate:true`，HTTP 422） |
| `cal.com/cal.com` | 多租户数据模型 | org 为租户根，connection/customer/invoice/rules 均挂 org/connection 外键，规则模板 per-org 落库 | `orgs` / `stripe_connections` / `dunning_rules`（org+category+offset 唯一） |

## 关键实现对照说明

1. **混合数据层**：`lib/stripe/provider.ts` 定义统一 Provider 接口（对齐 next-forge 的 provider 抽象思路），`mock.ts` 与 `live.ts` 各自实现；`STRIPE_MODE` 环境开关选择。mock 模式下「模拟事件」按钮走 `api/webhooks/stripe/connect` 的同一条处理路径，保证逻辑可测。
2. **失败分类**：decline code → 四类（soft/expired/hard/invoice_unpaid）的映射收敛在 `lib/stripe/classify.ts`，未知码保守归 soft（先重试），空码归 invoice_unpaid；有单测覆盖。
3. **催收引擎**：`lib/dunning/engine.ts` 的 `evaluatePause` / `dueOffsets` 是纯函数（对齐 cal.com 把业务决策抽纯函数便于测试的做法），暂停条件：已付/作废/争议/退订/24h 上限 5 封；当前通过单进程组织锁、事件查重和发送原子 claim 降低重复投递风险，(invoice_id, rule_id) 数据库唯一约束仍需 schema 审批。
4. **邮件层**：mock 写 `email_outbox` 表（Dashboard 可预览），live 走 Resend，含品牌显示名、Reply-To、退订链接（短时 HMAC token → suppression_list），并向 provider 传幂等键。
5. **Webhook 边界**：Connect endpoint 只处理连接账户事件，平台订阅事件使用独立 `/api/webhooks/stripe/platform` endpoint 与独立 secret；这条边界借鉴 Stripe 官方“平台账户事件与 connected account 事件分开路由”的模型。

## 检索时间

2026-10-17（Phase 1 开发期间）。

## 前端 UI 重设计参考（2026-10-20 追加）

**参考仓库**：`JCodesMore/ai-website-cloner-template`

**分析结论**：该仓库本质是「AI 网站克隆工作流模板」（观察目标站 → 复刻构建 → Playwright 截图对比迭代），并非 UI 案例库；但其技术底座是 2026 版 shadcn/ui 设计令牌体系，可直接借鉴的部分如下：

| 借鉴模式 | 说明 | 本项目落点 |
| --- | --- | --- |
| CSS 变量语义令牌 | `background/foreground/card/primary/muted/accent/destructive/border/ring` 等语义变量 + `@theme inline` 映射，组件只用语义类不写字面颜色 | `src/app/globals.css`；`components/ui.tsx` 全部改为 `bg-card text-foreground` 等令牌类 |
| `sidebar-*` / `chart-*` 令牌组 | 深色侧栏与图表专用色独立于主色调管理 | `globals.css` 中 `sidebar: #0b1023` 系列与 `chart-1/2/3`（靛蓝/琥珀/红，账龄语义三色） |
| cva 按钮变体 | class-variance-authority 管理 default/outline/ghost/destructive 等变体 + `focus-visible` 光环 + `active:translate-y-px` 微交互 | `components/ui.tsx` Button/Badge 变体化（对外 API 不变） |
| `.dark` 类切换模式 | 暗色令牌挂 `.dark` 选择器而非媒体查询，主题可控 | 本项目取反用：**单浅色主题**，删除 `@media (prefers-color-scheme: dark)`，`:root` 加 `color-scheme: light`，免疫 OS 深色模式（修复白字白底根因） |
| 观察→构建→截图对比工作流 | 改动后 Playwright 截图目检对照检查单 | 本次重设计的验证流程（含系统深色模式回归截图） |

**仅借鉴模式，未复制任何代码。**
