# 法律事实与决策台账（内部，不发布）

更新：2026-10-31。本文件是五份法律文档的唯一事实源；公开文档不得出现本文件未确认的事实。

## A. 经营者已确认的决策

| 决策 | 结果 | 日期 |
|---|---|---|
| 文档署名主体 | Oweline（由其开发者——位于中国的独立运营者——运营的个人软件产品），联系地址 support@oweline.com | 2026-10-31 |
| 适用法律写法 | 双轨：中华人民共和国法律为基础法域 + 国际合规框架专节 + 强制法保留；争议=30 日协商→经营者主要营业地有管辖权的法院或双方书面同意的仲裁机构（不虚构机构名） | 2026-10-31 |
| 只读导出 | 改代码放行（export 不受 read_only 阻断，READ_ONLY_TIER.features.csvExport=true） | 2026-10-31 |
| 托管商 | 阿里云 ECS + RDS PostgreSQL + OSS（美国弗吉尼亚）；Cloudflare DNS/CDN/WAF；GitHub 源代码/CI | 2026-11-04 |
| 主要数据地区 | 生产计算与数据库：美国弗吉尼亚；Cloudflare 全球边缘；Resend/Creem/Stripe 按其实际区域处理 | 2026-11-04 |
| 语言优先级 | 英文为合同优先语言，中文为忠实对齐译本 | 2026-10-31 |
| 免费用户责任保底 | 12 个月费用与 USD 100 取高者（律师可调） | 2026-10-31 |
| 退款窗口口径 | 自付款时间戳起 30 个日历日（UTC），窗口内申请即可 | 2026-10-31 |

## B. 代码事实（2026-10-31 核对）

- Slack 通知已实现：src/lib/notify/slack.ts（hooks.slack.com 白名单）、Settings UI、gating.slackNotifications。文档保留 Slack。
- 只读状态阻断写操作：entitlements.evaluateAccess；导出已放行（见 A）。
- 删除账号：deleteAccountAction 要求 step-up+密码+输入 DELETE+订阅已取消；users 级联删除。
- Cookie 实测：Auth.js 会话、语言、cr_billing_intent（24h 签名）、注册短票、Google 关联 cookie；主题 localStorage；Turnstile。
- 验证码 10 分钟/短票 15 分钟/重置链接 1 小时；抑制名单永久保留；安全事件哈希 IP。
- Stripe 接入：BYO-Key 与 Connect 双路径；本地断开≠Stripe 撤销。
- Creem：MoR；升级=proration-charge-immediately+新周期起算；降档/周期缩短=下期生效。

## C. 发布阻断项（未关闭前不标注「最终生效」之外的承诺升级）

| # | 阻断项 | 责任方 |
|---|---|---|
| B1 | 主体与 Creem 商户身份一致性核对（个人运营者 vs Creem 注册资料） | 经营者 |
| B2 | 仲裁机构/管辖条款律师定稿 | 律师 |
| B3 | EU SCC 模块选择+UK Addendum 签署+TIA | 律师+经营者 |
| B4 | 托管商与备份实态确认，补附件 C/B | 经营者 |
| B5 | Resend 书面确认「商户自有发票提醒」模式（Resend AUP 明确禁止 Third-party debt collection, including collection notices）——问询要点：①商户自有商业发票、仅提醒、无债权受让/执法/协商、只读 Stripe、审批/授权自动发送、含付款链接与 opt-out；②Oweline 域代发+商户显示名/Reply-To；③SaaS 多商户代发与收件人许可证据、投诉处理 | 经营者 |
| B6 | Creem 书面确认「软件许可」类目（不含债务减免/金融服务/法律催收/人工催收服务） | 经营者 |
| B7 | 邮件正文清理 job、保留期终值落地 | 开发 |

## D. 问询与答复记录

（待填：日期、渠道、工单号、答复原文、适用范围）
