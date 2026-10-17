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
3. **催收引擎**：`lib/dunning/engine.ts` 的 `evaluatePause` / `dueOffsets` 是纯函数（对齐 cal.com 把业务决策抽纯函数便于测试的做法），暂停条件：已付/作废/争议/退订/24h 上限 5 封；事件唯一性靠 (invoiceId, ruleId) 查重来防重复投递。
4. **邮件层**：mock 写 `email_outbox` 表（Dashboard 可预览），live 走 Resend，含品牌显示名、Reply-To、退订链接（HMAC token → suppression_list）。

## 检索时间

2026-10-17（Phase 1 开发期间）。
