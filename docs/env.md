# Oweline 环境变量与运行模式说明（P2）

> 本文件只说明变量用途，不包含任何真实密钥。不要提交 `.env*`。
> 生产环境启动时会通过 `src/lib/env.ts` 做严格校验，缺项直接 fail-fast，不会带着半配置运行。

## 1. 运行模式总览

| 维度 | 本地审核 | 生产 |
| --- | --- | --- |
| 数据库 | 内嵌 PGlite（`.pgdata`），自动建表并灌入演示数据 | `DATABASE_URL` 指向同机 PostgreSQL 16（`127.0.0.1:5432`），只跑迁移、不灌种子 |
| 收款 | 本地 mock 订阅按钮 | Creem（Merchant of Record） |
| 客户 Stripe 连接 | 模拟连接按钮 | BYO-Key：客户自建只读受限密钥 + 自有 webhook |
| 邮件 | 催收邮件写 outbox；认证邮件默认写本地预览 | 催收与认证邮件均使用 Resend live |
| Demo 账号 | 可用 | 强制禁用（即使误配 mock） |

本地最小启动不需要任何外部账号：

```env
NEXT_PUBLIC_APP_URL=http://localhost:3100
NODE_ENV=development
```

## 2. 变量清单

### 应用与认证

| 变量 | 必需场景 | 说明 |
| --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | 所有环境 | 公开地址；生产必须 `https://`，用于重置密码、退订、Creem 回跳、webhook 提示 |
| `AUTH_SECRET` | 生产必需 | Auth.js 签名密钥，至少 16 字节 |
| `ENCRYPTION_KEY` | 生产必需 | AES-256-GCM 与签名令牌密钥，至少 32 字节；用于加密客户 Stripe 受限密钥与 webhook 签名密钥 |
| `NODE_ENV` | 运行时 | `production` 关闭 Demo、模拟 action、mock webhook，并要求全部生产变量 |
| `TURNSTILE_SITE_KEY` | 生产必需 | Cloudflare Turnstile 站点 key |
| `TURNSTILE_SECRET` | 生产必需 | Turnstile 服务端校验密钥；本地未配置时自动跳过校验 |
| `TURNSTILE_EXPECTED_HOSTNAME` | 可选 | Turnstile 响应里的 hostname 期望值 |
| `TRUST_PROXY_HEADERS` | 反向代理后设为 `1` | 启用后从 `cf-connecting-ip` / `x-real-ip` / `x-forwarded-for` 读取客户端 IP |
| `AUTH_URL` | 生产推荐 | Auth.js 公开 origin；本部署为 `https://www.oweline.com` |
| `AUTH_TRUST_HOST` | 反向代理后设为 `true` | 允许 Auth.js 信任代理转发的 Host |
| `APP_VERSION` | 生产推荐 | 部署脚本写入的 git SHA，供 `/api/health` 展示 |
| `AUTH_GOOGLE_ID` | Google 登录可选 | Google OAuth Web Client ID；留空则隐藏 Google 登录 |
| `AUTH_GOOGLE_SECRET` | Google 登录可选 | Google OAuth Web Client Secret；必须与 ID 同时配置 |

### 公网部署运行开关

生产默认 fail-safe；审核阶段保持关闭：

| 变量 | 默认 | 说明 |
|---|---|---|
| `PUBLIC_CHECKOUT_ENABLED` | `false` | 关闭普通访客的 Creem Checkout；内部测试用户由 `BILLING_BETA_USERS` 白名单控制 |
| `BUSINESS_SEND_ENABLED` | `false` | 关闭催收、审批发送、周报、出站 Webhook、Telegram/Slack；认证邮件不受影响 |

管理员仍受平台保护，不能自助购买；审核阶段内部 Checkout 验证使用 `BILLING_BETA_USERS` 中列出的非管理员测试账号。

审核阶段同时保持 `BILLING_SELF_SERVE_*`、Gmail/Graph/SMTP/BYO-ESP 全部关闭。完整 ECS/PostgreSQL/Cloudflare 手册见 `deploy/README.md`。

正式域名统一为 `https://www.oweline.com`；`auth.oweline.com` 仅用于认证邮件发件域，不是站点 origin，也不用于 OAuth 回调。

### 数据库

| 变量 | 必需场景 | 说明 |
| --- | --- | --- |
| `DATABASE_URL` | 生产必需 | Postgres 连接串；存在时使用 `postgres-js`（`prepare:false`，适配池化部署），否则回落 PGlite（生产环境禁止回落）。当前部署形态为同机自建 PostgreSQL：`postgres://oweline:<pwd>@127.0.0.1:5432/oweline?sslmode=disable` |
| `DB_POOL_MAX` | 生产可选，默认 `10` | 连接池上限。每个池连接对应一个独立的 PostgreSQL backend；与 PostgreSQL 同机运行（2GiB）时必须显式设为 `5` |
| `PGPASSWORD` | 生产必需（当 `DATABASE_URL` 不含密码时） | 数据库密码。刻意不放进 `DATABASE_URL`，避免密码出现在命令行、日志或进程列表中；运行时会注入连接串 |
| `CREEM_EVENT_STALE_MS` | 生产可选，默认 `600000` | 崩溃投递的死标记回收窗口（毫秒）。超过该窗口的未处理 Creem 标记会被回收并重新处理，避免事件被永久卡住 |

### 订阅计费（Creem）

| 变量 | 必需场景 | 说明 |
| --- | --- | --- |
| `CREEM_API_KEY` | 生产必需 | Creem 后台 Settings → API Keys |
| `CREEM_PRODUCT_STARTER_MONTH` | 生产必需 | Starter 月付 `$49` 产品 ID |
| `CREEM_PRODUCT_STARTER_QUARTER` | 生产必需 | Starter 季付 `$132 / 3 个月` 产品 ID |
| `CREEM_PRODUCT_STARTER_YEAR` | 生产必需 | Starter 年付 `$468 / 年` 产品 ID |
| `CREEM_PRODUCT_GROWTH_MONTH` | 生产必需 | Growth 月付 `$119` 产品 ID |
| `CREEM_PRODUCT_GROWTH_QUARTER` | 生产必需 | Growth 季付 `$321 / 3 个月` 产品 ID |
| `CREEM_PRODUCT_GROWTH_YEAR` | 生产必需 | Growth 年付 `$1,140 / 年` 产品 ID |
| `CREEM_WEBHOOK_SECRET` | 生产必需 | Creem Developers → Webhooks 的签名密钥 |
| `CREEM_API_BASE` | 可选 | 默认 `https://api.creem.io`；测试环境用 `https://test-api.creem.io` |

#### 自助订阅变更开关

自助升级 / 降级 / 周期变更由服务端开关控制。关闭开关**只停止新的变更请求**，已完成的付款与已排期的变更继续执行。

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `BILLING_SELF_SERVE_UPGRADE` | `off` | 同周期升档（补差价后立即生效）。Creem 契约验证完成前保持 `off` |
| `BILLING_SELF_SERVE_DOWNGRADE` | `off` | 同周期降档（期末生效）。验证前保持 `off` |
| `BILLING_SELF_SERVE_CYCLE_CHANGE` | `off` | 计费周期变更（期末生效）。验证前保持 `off` |

| `BILLING_BETA_USERS` | 空 | 开关设为 `beta` 时，只有逗号分隔的用户 ID 可以发起变更 |

计费安全约束：套餐、周期与产品 ID 只在服务端映射，前端提交的 `tier`/`cycle` 必须落在白名单内且不参与定价；6 个产品 ID 必须互不相同；订阅状态只以 Creem webhook 为准，事件中的 `product.price` 会再次与目录比对。

订阅变更的四条约束：**权益来自已付时段**（`entitlement_segments`），不来自 provider 的商品字段；**升档必须有付款凭证**（Creem 的已付交易），HTTP 200、product 已变或 status 变为 active 都不算；**降档与周期变更一律在已付期末生效**，今天不扣款也不退款；**外部变更不改权益**，只记录并进入人工复核。快照与幂等细节见 `docs/creem-contract-checklist.md`。

### 客户 Stripe 接入（BYO-Key）

不需要 Oweline 拥有 Stripe 平台账户。客户在自己的 Stripe 后台创建只读受限密钥，粘贴到 Settings 页。

| 变量 | 必需场景 | 说明 |
| --- | --- | --- |
| `STRIPE_EXPECT_LIVEMODE` | 生产必需 | `true` 只接受 live 事件，`false` 只接受 test-mode 事件 |
| `STRIPE_CLIENT_ID` | Connect OAuth 可选 | Stripe Connect OAuth Client ID；不使用 Connect OAuth 可留空 |
| `STRIPE_SECRET_KEY` | Connect OAuth 可选 | Stripe 平台 Secret Key；仅在使用 Connect OAuth 时配置 |
| `STRIPE_CONNECT_WEBHOOK_SECRET` | 可选 | 仅用于兼容旧的共享 Connect webhook；BYO 客户使用各自签名密钥 |
| `STRIPE_WEBHOOK_SECRET` | 可选 | 仅用于旧的平台 Stripe 订阅 webhook；当前 SaaS 订阅使用 Creem |
| `STRIPE_MODE` | 可选 | `live` 时本地也走真实数据；生产无需设置（生产始终使用真实数据） |

每个工作区有独立的 webhook 地址：`{NEXT_PUBLIC_APP_URL}/api/webhooks/stripe/connect/{connectionId}`。

### 邮件（Resend）

| 变量 | 必需场景 | 说明 |
| --- | --- | --- |
| `RESEND_MODE` | 催收/系统邮件 | 只控制催收与系统邮件；`mock` 写 outbox，生产必须为 `live` |
| `RESEND_API_KEY` | 生产必需 | Resend API key |
| `RESEND_FROM` | 生产必需 | 已验证发件地址 |
| `RESEND_WEBHOOK_SECRET` | 生产必需 | Resend/Svix 签名密钥，用于 delivered / bounced / complained 回写 |
| `RESEND_DOMAIN_API_KEY` | 生产必需 | 仅供服务端管理租户发件域名的 Resend Key；绝不暴露给用户 |
| `RESEND_DOMAIN_REGION` | 可选 | 域名发送区域，默认 `us-east-1` |
| `GMAIL_SEND_ENABLED` | P1 功能开关 | `true` 时显示 Gmail send-only 入口；生产还需完成 Google 敏感 Scope 审核 |
| `GMAIL_SEND_MODE` | P1 | `mock` 或 `live`；生产只能为 `live` |
| `GMAIL_OAUTH_CLIENT_ID` | Gmail 启用时必需 | 独立 Google OAuth Web Client，不得复用登录 Client |
| `GMAIL_OAUTH_CLIENT_SECRET` | Gmail 启用时必需 | 仅服务端保存 |
| `GRAPH_SEND_ENABLED` | P2 功能开关 | 默认 `false`；仅在 Microsoft Entra 应用与真实租户验收后开启 |
| `GRAPH_SEND_MODE` | P2 | `mock` 或 `live`；生产启用时必须为 `live` |
| `GRAPH_OAUTH_CLIENT_ID` | Graph 启用时必需 | 独立 Microsoft OAuth Web Client，不得复用登录 Client |
| `GRAPH_OAUTH_CLIENT_SECRET` | Graph 启用时必需 | 仅服务端保存 |
| `GRAPH_OAUTH_TENANT` | 可选 | 默认 `common`；个人账号与组织账号统一入口 |
| `SMTP_SEND_ENABLED` | P2 邀请试点 | 默认 `false`；不会向未获邀请组织显示入口 |
| `SMTP_SEND_MODE` | P2 | `mock` 或 `live`；生产启用时必须为 `live` |
| `BYO_ESP_ENABLED` | P2 合同能力 | 默认 `false`；只有签署 Scale 合同后才可开启 |
| `BYO_ESP_SEND_MODE` | P2 | `mock` 或 `live`；生产启用时必须为 `live` |

取得邮件服务商针对“商户账单提醒、多租户平台代发”的书面用途确认后，运营方使用以下命令启用 merchant provider。命令中的 reference 必须保存为真实工单号或批准文件编号：

```powershell
pnpm email:approve-provider -- --provider resend --reference "<written-approval-reference>"
```

Google Gmail mailbox policy 使用独立记录，审核完成后执行：

```powershell
pnpm email:approve-provider -- --provider google --role mailbox --reference "<google-verification-reference>"
```

Microsoft、SMTP 与合同制 BYO-ESP 分别使用独立政策记录，只有在对应用途边界、TLS/认证与真实发送验收完成后才可开启：

```powershell
pnpm email:approve-provider -- --provider microsoft --role mailbox --reference "<microsoft-approval-reference>"
pnpm email:approve-provider -- --provider smtp_qq --role mailbox --reference "<qq-approval-reference>"
pnpm email:approve-provider -- --provider smtp_163 --role mailbox --reference "<163-approval-reference>"
pnpm email:approve-provider -- --provider smtp_tencent_exmail --role mailbox --reference "<tencent-approval-reference>"
pnpm email:approve-provider -- --provider smtp_aliyun_exmail --role mailbox --reference "<aliyun-approval-reference>"
pnpm email:approve-provider -- --provider smtp_yahoo --role mailbox --reference "<yahoo-approval-reference>"
pnpm email:approve-provider -- --provider smtp_icloud --role mailbox --reference "<icloud-approval-reference>"
pnpm email:approve-provider -- --provider byo_resend --role byo_esp --reference "<scale-contract-reference>"
```

`smtp_139` 保持未批准且预设 `enabled=false`，直至取得官方加密端口和真实 TLS 证据。SMTP 入口还必须通过 `org_email_transport_entitlements` 进行组织级邀请；批准供应商本身不会自动向所有客户开放。

邀请单个组织时可复用同一命令：

```powershell
pnpm email:approve-provider -- --provider smtp_qq --role mailbox --reference "<approval-reference>" --org "<org-uuid>" --transport smtp --max-connections 1
```

未执行该命令时，生产环境真实客户催收保持 `policy_pending`；认证邮件通道不受影响。

客户域名发送还要求独立的 ownership TXT；Provider verified 本身不构成域名归属证明。自定义域名创建后会生成 `_oweline-verify.<domain>`，只有该挑战、Provider 状态、policy 和 24 小时内的健康检查同时通过时才会进入可发送状态。
| `AUTH_MAIL_MODE` | 推荐显式配置 | `mock` 或 `live`；只控制认证邮件，不影响 Stripe、Creem 或催收邮件 |
| `AUTH_FROM` | 生产必需 | 认证邮件发件人（独立子域，如 `no-reply@auth.<domain>`） |
| `AUTH_RESEND_API_KEY` | 生产必需 | 认证邮件专用 Resend Key，与催收邮件隔离 |
| `AUTH_MAIL_DAILY_BUDGET` | 生产必需 | 认证邮件全局日预算（正整数），建议取 Resend 配额的一半 |
| `OTP_HMAC_KEY` | 可选 | 验证码 HMAC 密钥；未配置时从 `ENCRYPTION_KEY` 派生 |

认证邮件模式判定：

1. `AUTH_MAIL_MODE=mock`：只使用本地预览，不调用 Resend。
2. `AUTH_MAIL_MODE=live`：必须同时存在 `AUTH_FROM` 与 `AUTH_RESEND_API_KEY`，否则拒绝发送。
3. 未配置 `AUTH_MAIL_MODE`：同时存在 `AUTH_FROM` 与 `AUTH_RESEND_API_KEY` 时自动使用 live；只配置其中一项会 fail-closed，不会退回 mock。
4. 生产环境禁止 `AUTH_MAIL_MODE=mock`。

认证邮件只写 `system_mail_log`，不会进入用户可见的 `email_outbox`。Resend SDK 返回 `error` 或没有有效消息 ID 时均按失败处理；数据库状态 `accepted` 只表示服务商已接受发送，不表示最终送达。
### 本地认证邮件配置自检

在项目根目录运行：

```powershell
pnpm check:auth-env
```

该命令通过 Next.js 自身的 `@next/env` 加载 development 环境，按与开发服务器一致的优先级检查最终生效值，并逐项报告缺失、格式、覆盖和重复键情况。脚本不会调用 Resend，不会发送邮件，也不会输出认证 Key、Turnstile Secret、验证码或 token。

注意：脚本看到的是启动时的新环境快照，不会读取或热更新一个已经在运行的 dev server。修改 `.env.local` 后必须重启 dev server。

脚本分别输出 Authentication mail ready 与总体 Result。本地开发在 Turnstile 未配置时可继续绕过机器人校验，但缺失 Turnstile 变量仍会让完整配置检查返回失败；生产环境不能依赖该本地绕过。


### 任务与通知

| 变量 | 必需场景 | 说明 |
| --- | --- | --- |
| `CRON_SECRET` | 生产必需 | 保护 `/api/cron/dunning`、`/api/cron/reconcile`、`/api/cron/audit-cleanup`；支持 GET 与 POST，需带 `Authorization: Bearer <secret>` |
| `TELEGRAM_BOT_TOKEN` | 可选 | Telegram 通知；生产环境未完成 bot 归属验证时通知被拒绝 |

## 3. 生产 fail-fast 清单

`src/lib/env.ts` 在生产环境校验以下项，任一缺失即启动失败并输出缺失清单：

`DATABASE_URL`、`AUTH_SECRET`、`NEXT_PUBLIC_APP_URL`、`ENCRYPTION_KEY`、`CREEM_API_KEY`、`CREEM_WEBHOOK_SECRET`、`CREEM_PRODUCT_{STARTER,GROWTH}_{MONTH,QUARTER,YEAR}` 六项、`RESEND_API_KEY`、`RESEND_DOMAIN_API_KEY`、`RESEND_FROM`、`RESEND_WEBHOOK_SECRET`、`AUTH_FROM`、`AUTH_RESEND_API_KEY`、`TURNSTILE_SITE_KEY`、`TURNSTILE_SECRET`、`AUTH_MAIL_DAILY_BUDGET`、`CRON_SECRET`

额外校验：`NEXT_PUBLIC_APP_URL` 必须 https；`ENCRYPTION_KEY` ≥ 32 字节；`AUTH_SECRET` ≥ 16 字节；`STRIPE_EXPECT_LIVEMODE` 只能是 `true` / `false`；`AUTH_MAIL_MODE` 只能为 `mock` / `live`，且生产环境不能为 `mock`。

`PUBLIC_CHECKOUT_ENABLED`、`BUSINESS_SEND_ENABLED` 不是必填项；未设置时生产默认 `false`，非生产默认 `true`。若显式设置，只接受 `true/false/1/0/on/off`。`AUTH_URL` 若设置必须为 https origin。

## 4. 安全边界（现行）

- 生产环境不灌种子数据，Demo 账号与模拟事件在服务端被拒绝，即使误配 `STRIPE_MODE=mock`。
- 生产环境使用 PGlite 会被视为配置错误（`DATABASE_URL` 缺失即启动失败）。
- 客户 Stripe 受限密钥以 AES-256-GCM 加密存储，AAD 绑定组织 ID；UI 只显示后四位。
- 拒绝 `sk_` 全权限密钥，只接受 `rk_live_` / `rk_test_` 形式的受限密钥。
- 每个连接使用独立 webhook 签名密钥；未通过验签的请求在业务处理前被拒绝。
- Creem 与 Stripe Connect 的 webhook 端点分离，计费事件不能通过租户端点写入套餐。
- 订阅、试用、额度判定全部在服务端；客户端无法通过参数提升套餐。
- 试用以规范化邮箱 + Stripe 账户双台账限制，删除账号不恢复试用资格。
- 启用 MFA 的账号在执行导出、批准、Checkout、Portal、连接/断开等敏感操作前需要 15 分钟内 step-up。

## 5. 上线前剩余外部依赖

以下不阻塞代码开发，但阻塞真实收费与真实数据：

1. Creem 账户：API key、Starter/Growth 产品 ID、webhook secret；
2. Resend：API key、已验证发件域、webhook secret；
3. 同机自建 PostgreSQL 16 连接串；
4. 至少一个真实 Stripe 商户作为设计伙伴，提供 `rk_...` 测试密钥完成端到端联调。
