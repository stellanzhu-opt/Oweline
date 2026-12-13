# Oweline 最终对齐基线

审计日期为 2026-12-13（Asia/Shanghai）。以用户提供的 12 月 11 日收敛规格核对本地源码、GitHub 和正在服务的生产网站。

## 版本与证据

- GitHub `main` 和生产健康接口的版本均为 `b845624d41ab3a752fa5b2c1d9f0cf61e3fe889b`，健康接口返回应用及数据库 `ok`。[GitHub 提交](https://github.com/stellanzhu-opt/Oweline/commit/b845624d41ab3a752fa5b2c1d9f0cf61e3fe889b) · [生产健康接口](https://www.oweline.com/api/health)
- PR #16 和 #17 的合并提交可在本地历史中追溯。工作分支 `fix/production-runtime-secret-path` 有本地检查点提交 `39ba806` 和四个既有未跟踪文件。迁移链末端为 `0030`。[升级 PR](https://github.com/stellanzhu-opt/Oweline/pull/16) · [部署修复 PR](https://github.com/stellanzhu-opt/Oweline/pull/17)
- 该精确 SHA 的 GitHub CI 已通过 PostgreSQL、verify 和 e2e 作业，release-artifact 作业被取消。独立部署运行的 build 和 deploy 均成功。[CI](https://github.com/stellanzhu-opt/Oweline/actions/runs/48598662276) · [部署](https://github.com/stellanzhu-opt/Oweline/actions/runs/48599869951)
- 生产首页仍承诺解释每次拒绝，并把客户邮件与内部通知一并介绍；首页 ROI 先验输入容易被理解为观测到的增长。公开演示已带 Sample Data 标签并展示应收工作台。定价显示 Scale 联系销售；匿名页面和环境变量默认值不能证明真实运行开关。集成页的 Telegram 和 Slack 带 Roadmap 描述，须按实际渠道和权限统一。[首页](https://www.oweline.com/) · [定价](https://www.oweline.com/pricing) · [演示](https://www.oweline.com/audit/demo) · [集成](https://www.oweline.com/integrations)

## 正确性与产品差距

| 范围 | 状态 | 只读核查 |
| --- | --- | --- |
| F1 工作台 | Implemented | 工作台、筛选、Next Action 和到达路径已存在。概览仍并列显示旧失败事件计数；部分付款及非美元的跟进金额需要校正。 |
| F2 案件 | Implemented | Promise、客户争议、任务和外部付款核实模块已存在。发布验收须复核发送暂停和并发。 |
| F3 付款入口 | Implemented | Stripe Hosted Invoice 安全降级已有代码。真实权限和链接时效仍需 Sandbox。 |
| F4 付款事实 | Implemented | 台账、快照、报表分币种与覆盖判定已有；周报将发票累计付款金额计为周内付款，可能把之前的部分付款带进当周。 |
| F5 Copilot | Implemented | 规则诊断、可选模型和草稿确认已有。真实模型放行证据待核实。 |
| F6 内部提醒 | Implemented | 持久扫描游标和通知入口已存在。生产 Worker、Cron 和真实通道尚待现场证据。 |
| Stripe、Creem、邮件 | Blocked | 尚无本轮可复核的完整 Sandbox、Creem 测试交易和按账户授予的供应商用途批准。 |
| 运行和灾备 | Blocked | 既有隔离 PG16 恢复记录可用。部署成功及制品 OSS 上传无法证明生产异地备份、生命周期、独立恢复与 PITR。 |

## 实施顺序和影响边界

1. 补齐精确 SHA 的 CI，并为已复现的金额和旧归因展示缺口加回归。
2. 保留账款台账 rollout 与历史格式兼容，按记录的币种、实际金额及可证实的时间窗口呈现报表。
3. 准备证据支持的产品文案和入口。真实外部验证决定商业放行状态。
4. 对照部署和供应商记录逐项验收。生产写入、密钥、发送开关及价格需要独立的明确授权。
