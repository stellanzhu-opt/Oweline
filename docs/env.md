# 环境变量与 Mock / Live 切换说明

## Phase 1（本地审核）默认值

`.env.local` 已预填，零外部账号即可完整体验：

```ini
AUTH_SECRET=dev_auth_secret_change_in_production_0123456789
AUTH_TRUST_HOST=true
ENCRYPTION_KEY=dev_encryption_key_32bytes_0123456789ab
NEXT_PUBLIC_APP_URL=http://localhost:3000
STRIPE_MODE=mock
RESEND_MODE=mock
CRON_SECRET=
```

- 登录页已预填演示账号 `demo@charget.app`，一键进入 Dashboard。
- 首次启动自动完成：建表（`drizzle/*.sql`）+ 播种（1 org、10 客户、40 张发票、10 条失败记录、默认规则模板）。
- 数据落在 `charget/.pgdata`（PGlite 内嵌库，已 gitignore）。重置数据：删除该目录后重启 `pnpm dev`。

## 所有环境变量一览

| 变量 | 用途 | Mock 模式是否必需 |
| --- | --- | --- |
| `AUTH_SECRET` | Auth.js 会话签名 | 是（dev 已填） |
| `ENCRYPTION_KEY` | Stripe access token AES-256-GCM 加密、退订 token HMAC | 是（dev 已填） |
| `NEXT_PUBLIC_APP_URL` | OAuth 回调 / 退订链接 / webhook 展示 | 是（dev 已填） |
| `STRIPE_MODE` | `mock` / `live`，决定 Stripe 数据层走哪条路径 | 是 |
| `RESEND_MODE` | `mock` / `live`，决定邮件走 outbox 表还是 Resend | 是 |
| `CRON_SECRET` | `/api/cron/*` Bearer 校验；留空表示本地不校验 | 否 |
| `STRIPE_SECRET_KEY` | live 模式 Stripe SDK 密钥 | live 必需 |
| `STRIPE_CLIENT_ID` | Connect OAuth client id | live 必需 |
| `STRIPE_CONNECT_WEBHOOK_SECRET` | Connect 平台级 webhook 验签 | live 必需 |
| `STRIPE_PRICE_STARTER` / `_GROWTH` / `_SCALE` | 三档订阅的 Stripe Price ID | live 必需 |
| `RESEND_API_KEY` | Resend 发信密钥 | live 必需 |
| `RESEND_FROM` | 发件显示名与地址，如 `"ChargeRecover <billing@x.com>"` | live 必需 |

## 切换到 Live 模式的步骤

1. 在 Stripe Dashboard 创建/记录：Secret Key、Connect client id、三个订阅 Price ID、Connect 平台级 Webhook endpoint（URL：`<APP_URL>/api/webhooks/stripe/connect`）并复制签名密钥。
2. 取消 `.env.local` 中对应注释并填入真实值；将 `STRIPE_MODE=live`、`RESEND_MODE=live`。
3. 重启 `pnpm dev`；Dashboard 侧栏徽章变为 `live`。
4. Settings 页「Connect with Stripe」走真实 Connect OAuth（read-only scope），回调 `api/stripe/oauth/callback` 用 code 换 token，token 以 AES-256-GCM 加密落库。
5. Webhook 事件将做验签（`STRIPE_CONNECT_WEBHOOK_SECRET`）、按 `event.account` 路由租户、以 event.id 幂等去重。
6. Billing 页订阅走真实 Stripe Checkout；邮件经 Resend 真实发送（带 Reply-To 与退订链接）。

## Cron 说明（上线时）

- `POST /api/cron/dunning`：每小时，催收周期。
- `POST /api/cron/reconcile`：每日，全量对账。
- Header：`Authorization: Bearer <CRON_SECRET>`（未设置 CRON_SECRET 时本地不校验，生产必须设置）。

## V1.2 新增说明（试用状态机与门禁）

- **注册即试用**：`/signup` 创建 user + org + `plans_billing{plan:"trial", trial_ends_at:+14d}`；试用到期后**懒降级**为 `read_only`（无需 cron），引擎按租户跳过，Dashboard 显示升级横幅。
- **演示账号豁免**：`demo@charget.app` 固定 `plan:"free"`（Growth 级全功能），仅存在于 mock 审查模式；live 模式无演示账号。
- **门禁接线**：`lib/plans/gating.ts` 为单一真值源，Billing 页直接渲染该配置；`tierAllows/canAddRule/resolvePlanRow` 已接进引擎、审批、规则动作。
- **历史回填**：Settings 页「Import last 90 days」→ `/dashboard/backfill` 按账龄桶批量确认；导入发票 `backfill_status="imported"` 在确认前不进催收。