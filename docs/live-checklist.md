# Live 上线检查清单（V1.2）

> 本清单覆盖 Live 联调所需的全部外部条件。**本期（V1.2）代码已就绪**：全部接线点已实现并由环境开关控制；以下每一步都需要真实 Stripe 账号与自有域名。

## 1. 域名与发件信任（生死线 — 竞品差评反复出现「邮件进垃圾箱/像诈骗」）

Starter 档使用**平台共享发件域**（如 `notify.charget.app`），Growth 档将支持自有域名（Coming soon）。共享域必须完成：

1. 在 Resend（或等价 ESP）添加域名 `charget.app` 与 `notify.charget.app`。
2. DNS 记录（在域名服务商处添加，Resend Dashboard 会给出确切值）：
   - **SPF**：`v=spf1 include:amazonses.com -all`（TXT @）
   - **DKIM**：Resend 提供的 3 条 TXT 记录（resend._domainkey.*）
   - **DMARC**：`v=DMARC1; p=none; rua=mailto:dmarc@charget.app`（TXT _dmarc）— 上量后收紧到 quarantine
3. 验证域名状态为 Verified 后，设置 `RESEND_FROM="ChargeRecover <notify@charget.app>"`。
4. 每封催款邮件已内置：org.brandName 显示名 + Reply-To（org.replyToEmail）+ HMAC 签名退订链接 — 无需额外配置。

## 2. Stripe 账号与密钥

| 步骤 | 操作 |
| --- | --- |
| 1 | Stripe Dashboard → Developers → API keys：复制 **Secret Key** → `STRIPE_SECRET_KEY` |
| 2 | Connect（https://dashboard.stripe.com/connect）→ 创建平台账户 → Settings → 复制 **Client ID**（`ca_...`）→ `STRIPE_CLIENT_ID` |
| 3 | Connect Settings → OAuth settings：Redirect URI 填 `<APP_URL>/api/stripe/oauth/callback` |
| 4 | 三档订阅：Products → 创建 Starter $49 / Growth $119 / Scale $249 月度订阅价 → 复制 **Price ID**（`price_...`）→ `STRIPE_PRICE_STARTER` / `_GROWTH` / `_SCALE` |
| 5 | Webhook endpoint：`<APP_URL>/api/webhooks/stripe/connect`，订阅事件 `invoice.payment_failed`、`invoice.paid`、`customer.subscription.created/updated/deleted`、`charge.dispute.created` → 复制签名密钥 → `STRIPE_CONNECT_WEBHOOK_SECRET` |

## 3. 环境变量最终形态（.env.production）

```ini
NEXT_PUBLIC_APP_URL=https://app.charget.app   # https 必须
STRIPE_MODE=live
RESEND_MODE=live
CRON_SECRET=<长随机串>
# ↓ 以上第 2 节的 6 个 Stripe 值 + 第 1 节的 2 个 Resend 值
```

## 4. 联调验收清单（按序执行）

1. `STRIPE_MODE=live` 重启 → 侧栏徽章变 `live`。
2. 注册新账号 → 确认试用横幅显示「剩余 14 天」。
3. Settings → Connect with Stripe → 真实 OAuth → 回调后状态 `active`。
4. Settings → Import last 90 days → 拉取真实发票 → `/dashboard/backfill` 审查 → 按账龄桶确认 → 确认后引擎可催收。
5. 手动触发一次失败支付（Stripe test/live 卡）→ webhook 验签入库 → 事件幂等（重复投递不重复处理）。
6. 审批一封邮件 → Resend 真实送达 → 检查 SPF/DKIM 对齐（mail-tester 或 Gmail「显示原始邮件」应显示 PASS）。
7. Billing → Subscribe via Stripe → Checkout → `customer.subscription.*` webhook 回写 plan 状态。
8. Cron 配置（上线平台）：每小时 `/api/cron/dunning`、每日 `/api/cron/reconcile`，Header `Authorization: Bearer <CRON_SECRET>`。

## 5. 已知边界

- `read_only`（试用到期/已取消）用户的 org 会被引擎整租户跳过；Billing 页提示升级。
- 历史回填对已 `confirmed` 的发票幂等跳过，不会重复导入。
- 白标域名、AI 起草、Slack、API 为 Coming soon（门禁位已建），不在本次联调范围。