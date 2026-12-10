# Oweline 上线运维手册（P2）

> 当前目标部署形态：阿里云 ECS（Alibaba Cloud Linux 3.2104，美国弗吉尼亚）+ 同地域 RDS PostgreSQL + Cloudflare 代理 + Nginx + systemd Web/Worker。
> 当前可执行手册见 `deploy/README.md`；本文件保留历史 Vercel 说明，第 1 节不再作为当前部署步骤。
> 客户 Stripe 数据通过 BYO-Key（客户自带只读受限密钥）接入，无需平台 Stripe 账户。

## 1. 历史 Vercel 部署步骤（当前不执行）

1. 在 Neon 创建数据库，取连接串（建议使用 pooled connection string）。
2. 在 Vercel 导入仓库，按 `docs/env.md` 配置全部生产变量。
3. 首次部署后执行数据库迁移（三选一，任选其一并只执行一次）：
   - 本地执行 `DATABASE_URL=... pnpm exec drizzle-kit migrate`；
   - 或使用 Neon SQL Editor 依次执行 `drizzle/0001` 至 `drizzle/0006`；
   - 或临时设置 `ALLOW_REMOTE_MIGRATE=1` 后访问一次应用（不推荐，仅应急）。
4. 确认生产环境未写入演示数据：登录页不应出现 Demo 按钮。
5. 在 Creem 后台创建 **6 个**订阅产品（每个档位 × 周期一个独立产品），把产品 ID 填入对应环境变量：

| 产品名 | 价格（美分） | billing_type | billing_period | 环境变量 |
| --- | --- | --- | --- | --- |
| Oweline Starter — Monthly | 4900 | recurring | every-month | `CREEM_PRODUCT_STARTER_MONTH` |
| Oweline Starter — Quarterly | 13200 | recurring | every-three-months | `CREEM_PRODUCT_STARTER_QUARTER` |
| Oweline Starter — Annual | 46800 | recurring | every-year | `CREEM_PRODUCT_STARTER_YEAR` |
| Oweline Growth — Monthly | 11900 | recurring | every-month | `CREEM_PRODUCT_GROWTH_MONTH` |
| Oweline Growth — Quarterly | 32100 | recurring | every-three-months | `CREEM_PRODUCT_GROWTH_QUARTER` |
| Oweline Growth — Annual | 114000 | recurring | every-year | `CREEM_PRODUCT_GROWTH_YEAR` |

   - 币种统一 USD，`tax_category=saas`。
   - Creem 的测试目录与正式目录互相独立，两套环境都要各建一遍。
   - 产品 ID 必须互不相同；启动校验会拒绝重复。
   - 服务端在下单前会用 `GET /v1/products?product_id=` 校验价格与周期，与上表不一致会直接拒绝下单。
6. 在 Creem 后台创建 webhook，指向 `https://<域名>/api/webhooks/creem`，订阅
   `checkout.completed`、`subscription.*`、`refund.created`、`dispute.created`。
7. 在 Resend 验证发件域，把 webhook 指向 `https://<域名>/api/webhooks/resend`。
8. 在 Vercel 配置 `CRON_SECRET`；Vercel Cron 会自动以 `Authorization: Bearer <CRON_SECRET>` 调用。

## 2. Cron 说明

> ECS 部署使用独立 Worker 进程调用同源 cron 路由；下表 Vercel Cron 仅作历史参考。

`vercel.json` 已声明三条任务：

| 路径 | 频率 | 用途 |
| --- | --- | --- |
| `/api/cron/dunning` | 每小时 | 执行催收规则、恢复暂停事件、发送邮件 |
| `/api/cron/reconcile` | 每天 03:00 | 从各客户 Stripe 拉取发票并对账 |
| `/api/cron/audit-cleanup` | 每天 03:30 | 清理过期审计报告 |

注意：Vercel Hobby 计划只允许每天一次的 Cron。要保证催收按小时运行，需要 Pro 计划；否则退化为每天一次，催收时效下降。

## 3. 客户接入 Stripe 的流程（BYO-Key）

1. 客户注册并完成邮箱验证。
2. 进入 Dashboard → Settings，页面展示该工作区专属 webhook 地址：
   `https://<域名>/api/webhooks/stripe/connect/<connectionId>`
3. 客户在 Stripe Dashboard → Developers → API keys → Create restricted key：
   - Invoices：Read
   - Customers：Read
   - Charges：Read
   - PaymentIntent 与 Dispute 相关资源：读取权限，按实际端点版本在 Sandbox 核实面板名称和可用性。
   - 其余全部 No access
4. 客户在 Stripe → Developers → Webhooks 新建端点，填上面的专属地址，订阅
   `invoice.payment_failed`、`invoice.payment_succeeded`、`invoice.payment_action_required`、`invoice.paid`、`invoice.updated`、`invoice.voided`、`invoice.marked_uncollectible`、`charge.dispute.created` 和 `charge.dispute.closed`，复制 signing secret。以该端点的 Stripe API 版本实际可选事件为准。
5. 客户把 `rk_...` 与 `whsec_...` 粘贴到 Settings 表单。
6. 服务端行为：
   - 校验前缀，拒绝 `sk_` / `pk_`；
   - 用该密钥调用 `GET /v1/account` 确认有效并取账户 ID；
   - 用 `GET /v1/invoices?limit=1` 验证发票读权限；
   - AES-256-GCM 加密后落库（AAD 绑定组织 ID）；
   - 立即触发首次对账；失败会记录安全事件并由每日 Cron 重试。
7. 未填写 webhook secret 时仍可连接，但只有每日对账能发现新失败，界面会显示警告。

### 第 01 轮 Stripe 事件队列上线

1. 先在隔离 PostgreSQL 16 验证 `0022_stripe_merchant_event_projection`，测试旧事件记录保留、并发认领与迁移后的版本回退。经生产授权后，先应用兼容迁移，再部署能够消费新旧记录的应用。
2. `STRIPE_MERCHANT_EVENTS_ENABLED` 默认为关闭，此时商户事件经持久账本和统一投影同步处理，完成才返回 2xx。启用后，持久化即返回 2xx，随后由应用或定时任务处理。使用 Stripe Sandbox 核实 BYO 与 OAuth 只读权限、端点实际事件 API 版本、签名投递与重放。读取付款或争议详情的权限不足时，连接页显示同步受限。
3. 启用后，Webhook 返回 2xx 表示事件已接受。业务结果由账本的处理时间与错误记录确认。Dunning 和 Reconciliation Cron 的 `stripeEvents` 摘要分别报告处理、失败、待处理与耗尽数量。持续积压时先查连接状态、API 读取权限、Worker 健康与最近一次认领结果。
4. 回退时先关闭异步确认并保留能够消费新记录的应用版本，直到待处理已排空。耗尽项须在回退前完成调查与对账。需要时使用 `BUSINESS_SEND_ENABLED=false` 暂停业务发送。代码回退后保留兼容迁移和账本，避免已经确认的事件失去追踪记录。

## 4. 故障排查

| 现象 | 排查方向 |
| --- | --- |
| 设置页提示 `Stripe rejected this key` | 密钥已撤销、账户被限制，或粘贴时截断 |
| 提示 `cannot read invoices` | 受限密钥未开启 Invoices: Read |
| 提示 `already linked to another workspace` | 该 Stripe 账户已被其他组织绑定，需人工确认归属 |
| webhook 返回 404 | 连接未激活或 connectionId 不存在 |
| webhook 返回 400 `invalid_signature` | 客户粘贴的 signing secret 与端点不匹配，或转发时改写了 body |
| 连接后无新事件 | 未配置 webhook secret（只走每日对账），或 `STRIPE_EXPECT_LIVEMODE` 与事件模式不符 |
| 订阅未生效 | 检查 Creem webhook 是否可达、`CREEM_WEBHOOK_SECRET` 是否正确、`provider_events` 是否有失败记录 |
| 发送失败 | 查看 outbox 与 `email_deliveries.status`，确认 Resend 域名验证与抑制列表 |
| 生产启动即崩溃 | 按报错中的缺失变量清单补齐环境变量 |

## 5. 数据与恢复

- 备份：托管 Postgres 自带时间点恢复；上线前做一次 `pg_dump` 全量备份并验证恢复。
- 删除账号：需要密码 + `DELETE` 确认，启用 MFA 时还需 step-up；试用台账保留（不影响删除权，但阻止重复领取试用）。
- 审计报告：30 天过期，由 Cron 清理。
- 密钥轮换：更换 `ENCRYPTION_KEY` 会导致已存储的客户密钥无法解密，必须先实现重加密脚本；在生产轮换前务必备份并离线演练。

## 6. 中国大陆访问说明

## 7. P2 多通道邮件故障处置

- `policy_pending` / `review_expired`：真实客户发送保持关闭；不要用 mock 结果或 OAuth 成功替代书面用途批准。
- `unknown`：先在对应供应商后台核对请求与消息归属；只有管理员可在 `/admin` 标记 accepted 或 retryable，禁止跨 provider 自动重发。
- `complaint_suspended`、`provider_suspended`、`identity_locked`：普通用户无权解除；管理员复核证据后通过 `/admin` 解除并写入安全审计。
- Graph：401 只允许刷新一次；`invalid_grant`、管理员策略阻断或账号禁用进入 `reauth_required` / `provider_blocked`，不得扩大为 Mail.Read 或 application Mail.Send。
- SMTP：仅允许代码内固定预设；TLS、SNI、证书或 DNS 公网地址校验失败时停止发送。139 在官方加密端点确认前保持 disabled。
- BYO-ESP：只有有效 Scale 合同、active entitlement、approved provider policy 且环境开关开启时才可接入；断开后提示客户到自有 ESP 后台撤销 Key/Webhook。

- 采用自定义域名 + Cloudflare 代理，尽力保障可达性，但不承诺稳定性；本产品目标用户是海外 Stripe 商户。
- 未做 ICP 备案，因此不保证在中国大陆网络的长期可用性；如有需要，应单独规划合规与加速方案。

