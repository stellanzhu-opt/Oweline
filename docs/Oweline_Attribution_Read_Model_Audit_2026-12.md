# 归因读端审核

| 读端 | 状态 | 口径 |
| --- | --- | --- |
| Dashboard Overview | Implemented | 付款读取已启用的逐笔台账，移除旧失败计数卡和旧比例图。当前余额按币种展示，电话跟进使用剩余金额和发票币种。 |
| Receivables Workspace | Implemented | 使用逐笔查询，发票详情显示分类、置信度及版本。汇总按当前可证实覆盖切换。 |
| Recovery Summary | Implemented | 逐笔付款按币种、类型、归因分类和版本聚合。报告明确标注 UTC 起止和结束日不纳入，账款差额与期间付款来源缺口分别表达。 |
| Weekly Digest、预览、邮件、摘要通知 | Tested | 共用付款台账展示。台账关闭时提示不可用，覆盖不全时显示已观察小计。旧实现把累计已付额算入本周，回归用例先失败后通过。 |
| Admin | Implemented | 队列及订阅分析读取内部操作事件及订阅状态。指标中的首次行动包含审批、承诺、争议或外部付款报告。 |
| CSV、PDF | Implemented | 发票导出作为发票快照。旧报告导出需以其对应页面和已有权限验收，不能用发票累计额替代本期逐笔付款。 |
| 可分享健康报告 | Implemented | 完整台账优先。历史快照兼容，显式标为已解决失败记录的历史推断。 |
| 付款通知 | Implemented | 邮件和通知的历史类别用于说明观察到的跟进时序；不可推导跟进导致付款。 |
| 公开首页、定价、演示 | Implemented | 首页去掉增量回款估算，示例仍带标签，定价用于比较容量与权益。 |
| 规则、自动授权 | Implemented | 既有 `our_flow` 仍为历史授权门槛。展示按类别和发票去重，标注历史记录。显示策略配置与实际外发资格分别判断。 |

主要变更位于 `src/lib/reports/recovery-summary.ts`、`src/lib/reports/weekly-digest.ts`、`src/components/recovery-summary.tsx`、`src/app/dashboard/overview/page.tsx` 与分享报告页面。无需数据库迁移、新环境变量或历史回填。回退为撤销对应应用差异，回退会恢复周报旧口径。
