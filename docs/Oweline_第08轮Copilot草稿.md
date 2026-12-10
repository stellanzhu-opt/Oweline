# 第 08 轮 Copilot 草稿

依据归档规格 §8。诊断沿用 Stripe 当前状态和现有工作台、案件暂停及发送规则。模型仅选择经审核的措辞，服务器负责付款事实、收件人、发件身份及付款入口。

## 验收与回退

先应用兼容迁移 `0029_copilot_draft_versions`，通过 `RECEIVABLES_COPILOT_ORGS` 开放规则界面。以规则模式和 Mock 验证诊断、草稿版本和人工确认。

真实模型调用默认关闭。放行时设置 `RECEIVABLES_COPILOT_MODEL_ENABLED=1`、明确的 `RECEIVABLES_COPILOT_MODEL_ORGS` 名单、`RECEIVABLES_COPILOT_MODEL` 及服务端密钥 `RECEIVABLES_COPILOT_OPENAI_KEY`。真实调用前完成试点授权与供应商数据处理审核。撤销模型开关后保留规则草稿和既有记录。模型与邮件通道分别验收。

## 本地验收

隔离 PostgreSQL 16 已完成第 07 轮基线升级验证和最终版空库迁移。隔离数据库全量 Vitest 702 项通过。类型检查、lint、Windows 生产构建和 8 项工作台专项 Playwright 通过。草稿生成、预览无发送副作用、旧版拒绝和人工确认由数据库专项验证。

全量 Mock Playwright 85 项及 Linux standalone 构建和制品断言通过。真实 OpenAI 调用及真实外发未执行，仍按独立试点条件验收。
