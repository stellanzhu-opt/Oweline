# Oweline Live 模式验收清单

> 当前状态：代码路径已具备，但尚未在真实 Stripe/Resend 账户完成端到端联调。
> 本清单只用于验收，不代表生产已就绪。
> Scale 当前为 Contact Sales，不执行 `$249` 自助订阅，不销售未实现的自定义域、API、SLA 或品牌报告。
> 阿里云 ECS/RDS/Cloudflare 的部署验收见 `deploy/README.md`；审核阶段必须保持 `PUBLIC_CHECKOUT_ENABLED=false` 与 `BUSINESS_SEND_ENABLED=false`。

## 1. 准入条件

- [ ] 使用 Stripe 测试账户，而非生产密钥
- [ ] Stripe Connect 平台已启用
- [ ] 已配置 OAuth Redirect URI
- [ ] 已创建 Starter/Growth 月付 Price
- [ ] 已配置 Connect Webhook endpoint
- [ ] 已配置平台订阅 Webhook endpoint，且不复用 Connect secret
- [ ] Resend 发件域已验证
- [ ] `NEXT_PUBLIC_APP_URL` 为可公开回调的 HTTPS 地址
- [ ] `AUTH_SECRET`、`ENCRYPTION_KEY`、`CRON_SECRET` 为强随机值
- [ ] Stripe 测试事件设置 `STRIPE_EXPECT_LIVEMODE=false`
- [ ] `TRUST_PROXY_HEADERS=1` 仅在可信反向代理后启用
- [ ] `.env` 未被提交到仓库

## 2. Stripe OAuth

- [ ] 从 Settings 点击 Connect Stripe
- [ ] 跳转到 Stripe 官方授权页
- [ ] 完成授权后回到 `/api/stripe/oauth/callback`
- [ ] state 不匹配时被拒绝
- [ ] 授权失败时有可见错误
- [ ] 连接状态变为 active
- [ ] `stripe_account_id` 与授权账户一致
- [ ] access token 以密文保存
- [ ] 断开连接后本地授权被清除，Stripe 账户本身不被修改

## 3. 数据同步与 Webhook

- [ ] 手动 reconcile 能同步测试发票
- [ ] 每日 Cron reconcile 可运行
- [ ] 缺少 `CRON_SECRET` 时 Cron 返回 401
- [ ] Webhook 缺少签名时返回 400
- [ ] 错误签名被拒绝
- [ ] 正确签名事件可被处理
- [ ] Connect endpoint 拒绝 `customer.subscription.*`
- [ ] `event.account` 不匹配时被忽略且不误写其他租户
- [ ] 同一 `event.id` 重复投递不重复创建业务记录
- [ ] 处理中崩溃后 Webhook 重试可在短租约后继续处理
- [ ] `invoice.payment_failed` 更新失败记录
- [ ] `invoice.paid` 更新发票为已付
- [ ] `invoice.voided` / `invoice.marked_uncollectible` 更新状态
- [ ] 争议事件打开 dispute 并撤销自动放权

## 4. Checkout 与 Portal

- [ ] Starter Checkout 使用正确 Price ID
- [ ] Growth Checkout 使用正确 Price ID
- [ ] 成功回跳显示 `success=1`
- [ ] 取消回跳显示 `canceled=1`
- [ ] 缺少 Price 环境变量时显示明确错误
- [ ] Checkout metadata 带 userId
- [ ] 已有订阅用户不会再次创建 Checkout，而是进入 Portal
- [ ] Checkout ledger 的 user/org/customer/tier/price 与 Stripe subscription 完全一致
- [ ] Portal 能打开客户账单管理页
- [ ] Portal 凭 subscription 找到 customer
- [ ] 试用转付费后权益立即更新
- [ ] 取消后最终解析为只读

## 5. 邮件与退订

- [ ] `RESEND_MODE=live`
- [ ] Resend API key 有效
- [ ] `RESEND_DOMAIN_API_KEY` 仅配置在服务端并具备域名管理权限
- [ ] 已取得用途书面批准，并执行 `pnpm email:approve-provider -- --provider resend --reference "<工单号>"`
- [ ] `email_provider_accounts.policy_status=approved` 且 reviewed_at 在 90 天内
- [ ] 发件地址已完成域名验证
- [ ] Growth 可添加 1 个自定义域名，Scale 可添加 3 个
- [ ] 域名 DNS 的 SPF/DKIM 已验证，DMARC 已按现有策略检查
- [ ] `_oweline-verify.<domain>` ownership TXT 已由独立 nonce 验证
- [ ] 自定义域名已生成每域 sending key；管理 Key 与发送 Key 分离
- [ ] 域名 provider_status=verified、ownership=verified、health 在 24 小时内
- [ ] 用户界面未要求邮箱密码、IMAP/SMTP 密码、应用专用密码或用户 Resend Key
- [ ] Reply-To 为组织配置的回复邮箱
- [ ] 品牌名、客户名、发票号、链接已转义
- [ ] 空 outbox 仍能在发送前落记录
- [ ] 发送成功写 `sent`
- [ ] 发送失败写 `failed` 并保留错误可观察路径
- [ ] 同一幂等键不重复发送已成功邮件
- [ ] delivered/bounced/complained 通过 Resend Webhook 回写
- [ ] 退信与投诉收件人进入 suppression_list
- [ ] 多人路由符合当前套餐
- [ ] 规则级额外邮箱参与实际发送
- [ ] 已退订的额外联系人被单独过滤
- [ ] 退订 GET 不改变 suppression_list
- [ ] 退订 POST 后才写入 suppression_list
- [ ] 已退订客户不会收到后续催收

## 6. 催收引擎

- [ ] 默认规则成功生成事件
- [ ] Soft / Expired / Hard / Invoice unpaid 默认都需要审批
- [ ] 自定义规则可以新增并参与计算
- [ ] 待审批事件进入 Approvals
- [ ] 单条批准、批量批准、跳过、暂缓可用
- [ ] 24 小时发送上限生效
- [ ] 已付、作废、争议、未来承诺日暂停发送
- [ ] 暂停条件解除后恢复
- [ ] 进程崩溃遗留的 `sending` 事件在租约过期后可安全重试
- [ ] `partially_sent` / `failed` 在尝试上限内重试，超过上限停止
- [ ] 未连接用户不进入发送
- [ ] 超出套餐开票规模时不允许运行催收
- [ ] 7 天未处理审批自动跳过

## 7. 公开审计与隐私

- [ ] 未登录可运行 Demo 审计
- [ ] 登录用户审计自己的组织
- [ ] 报告 token 无法枚举
- [ ] 报告 30 天后不可访问或被清理
- [ ] `/api/cron/audit-cleanup` 可清理过期报告
- [ ] 页面 `noindex` 与 `no-referrer`
- [ ] 报告不显示客户姓名和发票明细
- [ ] OAuth 审计错误可见

## 8. 账号与安全

- [ ] 真实注册后生成 trial 行
- [ ] 邮箱验证前写操作保持只读
- [ ] 删除账号后使用同一邮箱重新注册不会重新获得 Trial
- [ ] OAuth 绑定过的 Stripe 账户不能给第二个工作区重复试用
- [ ] TOTP MFA 登录、恢复码、step-up 和退出所有设备可用
- [ ] 账户 JSON 导出不包含密码哈希、OAuth token 或 MFA secret
- [ ] 账号删除需要密码、MFA step-up 和删除确认
- [ ] 试用到期解析为 read_only
- [ ] 只读用户无法通过直接请求审批、发送、导入、导出
- [ ] Demo 在 live 路径不可登录
- [ ] production 模拟 action 不可调用
- [ ] production 未签名 mock Webhook 返回 404
- [ ] 密码重置链接只能使用一次
- [ ] 密码重置链接一小时后过期
- [ ] 多租户请求不能读取或修改其他组织数据
- [ ] CSP 强制生效，页面无 CSP 拦截错误

## 9. Gmail Send-Only P1

- [ ] Google Cloud 中创建独立 OAuth Web Client，不使用 `AUTH_GOOGLE_*`
- [ ] 回调 URI 为 `/api/mail/google/callback`
- [ ] Scope 仅为 `openid email profile gmail.send`
- [ ] `gmail.readonly`、`gmail.modify`、Send As 管理权限均未申请
- [ ] Google 敏感 Scope 审核通过
- [ ] `GMAIL_SEND_ENABLED=true`、`GMAIL_SEND_MODE=live`
- [ ] `email_provider_accounts(google/mailbox).policy_status=approved`
- [ ] 个人 Gmail 与 Google Workspace 主邮箱分别完成连接、测试、刷新、撤销和重新授权
- [ ] Token 加密、refresh 并发 CAS、invalid_grant 转 reauth_required 验证通过
- [ ] UI 只显示 accepted，不宣称 delivered

## 10. 生产化前置条件

### P2 Microsoft、SMTP 与 BYO-ESP

- [ ] `email_provider_accounts(microsoft/mailbox)` 已取得真实批准并设置 `approved`
- [ ] 独立 Microsoft OAuth Client 仅申请 `openid profile email offline_access User.Read Mail.Send`
- [ ] 个人 Outlook 与至少两个 M365 租户完成授权、202 accepted、刷新、管理员拒绝和撤销测试
- [ ] `email_provider_accounts(smtp_* / mailbox)` 逐供应商批准；未批准预设不显示入口
- [ ] SMTP 组织已通过 `org_email_transport_entitlements` 邀请，未使用任意 host/port
- [ ] QQ、163、腾讯企业邮、阿里企业邮、Yahoo、iCloud 分别完成 TLS、认证、测试发送和撤销
- [ ] 139 在取得官方加密端口和真实 TLS 证据前保持 disabled
- [ ] SMTP DNS/SSRF 测试覆盖私网、loopback、link-local、CGNAT、metadata 和 DNS rebinding
- [ ] Graph/SMTP 测试邮件均写入 `email_outbox` 与 attempt，不把 accepted 显示为 delivered
- [ ] Scale BYO-ESP 只有真实合同客户才创建 contract/entitlement；`BYO_ESP_ENABLED=false` 时入口不可见
- [ ] BYO Resend Key 仅保存域级 sending access Key，管理 Key 不进入发送面
- [ ] `provider_events` 验签、重放、乱序、hard/soft bounce、dead letter 与账户归属测试通过
- [ ] `sending_status` 的投诉/供应商/身份锁定只能由管理员解除

## 8. 订阅变更（Creem 契约）

自助升级 / 降级 / 周期变更在以下全部通过前不得对生产用户开放：

- [ ] `docs/creem-contract-checklist.md` 第 1 节的 12 个问题全部得到 Creem 书面答复
- [ ] 第 2 节的 12 格 sandbox 矩阵全部记录 before/after
- [ ] 同周期升级保留原 `current_period_end_date`（若不保留，已切换为「期末生效」预案）
- [ ] 升档只��� `subscription.paid` + 匹配交易确认后开放权益；失败卡与超时已验证不发高档
- [ ] `proration-none` 的真实语义已确认；若会立即改变 product，降档只走「取消续费 + 期末重购」
- [ ] 退款事件（`refund.created`）能回收权益；`dispute.created` 立即暂停发送
- [ ] 外部变更（用户在 Creem 后台改商品）只记录、不改权益
- [ ] 管理员账号在 UI / action / webhook / reconcile / mock 五条路径都无法发起变更
- [ ] 回滚开关 `BILLING_SELF_SERVE_*` 验证为「停止新请求、不撤销已付款与已排期变更」
- [ ] 升级差额、跨周期到期重购、撤销预约三条路径的人工验收完成

以下项目完成前，不得宣称可公开上线：

- [ ] Neon/Postgres 生产数据库
- [ ] 数据库迁移演练与回滚方案
- [ ] Redis 或等价共享登录限流
- [ ] Playwright 核心 E2E
- [ ] CI 构建与安全扫描
- [ ] 监控、告警与错误追踪
- [ ] 条款、隐私、DPA 与实际数据处理一致
