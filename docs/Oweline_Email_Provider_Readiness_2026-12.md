# 客户外发渠道验收

| 渠道 | 状态 | 证据及剩余工作 |
| --- | --- | --- |
| 托管 Resend | Blocked | 既有认证域验证和生产签名探测可用。候选关闭 Oweline 商业应收客户提醒。 |
| 商户自带 Resend / BYO ESP | Blocked | 候选也关闭 BYO Resend 客户提醒。其他 BYO ESP 需要独立的用途和实际交付证据。 |
| Gmail / Microsoft Graph | Blocked | 已有身份与用途门禁，待分别验证生产发信授权、撤销、Sent Items、节流和错误处理。Google 登录起始跳转仅证明登录授权入口。 |
| SMTP | Blocked | 受控通道实现已存在，独立的通道批准和隔离传输证据待补。 |
| SES / Postmark | Not Implemented | 本轮没有引入新通道。 |
| 人工草稿、发送确认 | Implemented | 草稿复制和人工发送确认是独立动作。人工确认与供应商接受、送达分别记账。 |

Resend 12 月 9 日公示规则禁止第三方债务催收，并声明无事前用例审批和政策例外。候选对托管和自带 Resend 的客户应收用途统一阻断，保留现有独立认证用途。其他渠道按各自政策和实际投递验收。[Resend 可接受使用政策](https://resend.com/legal/acceptable-use)

送出前锁内复核连接和 Stripe 投影版本，投影在交接窗口发生变化时暂停。
