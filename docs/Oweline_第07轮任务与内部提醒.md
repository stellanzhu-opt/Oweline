# 第 07 轮任务与内部提醒

依据归档规格 §5.6、§9。可将任务分配给当前组织所有者。延后影响该任务的内部提醒，发票上的付款承诺、争议和其他催收暂停由原规则继续维护。

## 灰度与回退

先应用 `0028_receivables_tasks_alerts`。用 `RECEIVABLES_TASK_ORGS` 开启试点任务界面。用 `RECEIVABLES_ALERT_ORGS` 配置提醒试点，并由 `RECEIVABLES_ALERT_WORKER_ENABLED=1` 启动 Cron 处理。组织可独立选择提醒类别及已配置的内部通道。关闭提醒调度后，已有任务和提醒历史仍可查询。

真实 Email、Telegram 和 Slack 使用现有内部通知目标、套餐权限与发送开关。真实外发使用独立获准的受控通道验收。

提醒调度每轮轮换扫描最多 50 个开启的组织，每个组织抽查最多 250 张开放发票。已付款抑制和延后状态在投递前重新查询。上线时观察触发到送达的延迟，尤其是超过单轮上限的组织。

## 迁移验证

隔离 PostgreSQL 16 已成功应用完整迁移链。迁移专项 10 项通过，包含在 `0028` 前植入第 04 轮追踪任务并在迁移后验证记录仍可用。

隔离 PostgreSQL 全量 Vitest 694 项通过，测试进程限为两个以控制并行临时 schema 的锁占用。类型检查、Windows 生产构建和 Linux standalone 制品断言已通过。
工作台专项 Playwright 7 项和全量 Mock Playwright 85 项通过。
