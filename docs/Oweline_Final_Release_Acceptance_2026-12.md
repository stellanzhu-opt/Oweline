# 最终发布验收矩阵

判定 **NOT READY**。此判定针对本轮整改的最终商业放行。生产站继续运行在 `b845624d41ab3a752fa5b2c1d9f0cf61e3fe889b`，Web 和数据库健康。

| 验收领域 | 状态 | 证据 |
| --- | --- | --- |
| 定位、ICP、网站 | Implemented | 双语应收异常定位、B2B 软件团队、示例工作台入口和权限说明已落地本地。 |
| F1 工作台 | Implemented | 现有工作台，概览以币种展示余额，并清理旧归因读端。 |
| F2 案件闭环 | Tested | 自动化覆盖案例、外部付款和基础边界。仍需真实业务试点。 |
| F3 付款入口 | Blocked | Stripe Sandbox 真实 Hosted Invoice 授权、时效和用户路径待验证。 |
| F4 台账 | Tested | 逐笔、覆盖、多币种和摘要回归。真实 Stripe 账单差额待核对。 |
| F5 Copilot | Implemented | 规则优先，模型为可选，人工审核和复制流程已有实现。 |
| F6 主动提醒 | Tested | 调度和提醒自动化证据已有。生产 Worker 及通知通道待验证。 |
| Stripe | Blocked | 真实 OAuth、BYO 和事件重投缺少本轮可复查证据。 |
| Email | Blocked | 涉及实际启用客户发送的账户需要用途许可及受控投递。 |
| Security | Tested | 线上 SHA 的 PostgreSQL 集成和 E2E 通过。整改中的交接补强仍需并发场景验收。 |
| Billing | Blocked | 套餐代码对照已做，Creem Test Mode 交易和订阅状态往返缺证据。 |
| Onboarding、Analytics | Implemented | 有注册、连接、首次同步和首次行动的产品路径和事件，真实目标客户旅程待验。 |
| Deployment | Production Verified | 线上 SHA、部署 SHA、完整 CI SHA 一致。本轮本地差异待构建独立制品。 |
| Backup | Blocked | 隔离 PG16 验证可用。生产远端备份恢复、生命周期和 Worker 心跳待验。 |
| Commercial | Blocked | 尚未取得真实访谈、试点和续用证据。 |

[精确 SHA 的 CI](Oweline_Final_CI_Closure_2026-12.md) · [生产运行](Oweline_Production_Operations_Closure_2026-12.md) · [总报告](Oweline_Final_Alignment_and_Production_Readiness_2026-12-11.md)
