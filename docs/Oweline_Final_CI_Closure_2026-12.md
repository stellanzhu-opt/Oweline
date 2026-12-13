# 精确版本 CI 收尾

线上及 GitHub `main` SHA 为 `b845624d41ab3a752fa5b2c1d9f0cf61e3fe889b`。

| 作业 | 状态 | 内容 |
| --- | --- | --- |
| postgres | Tested | PostgreSQL 16，真实迁移和集成测试，候选备份验证。 |
| verify | Tested | 类型、Vitest、lint、Linux standalone 构建和制品断言。 |
| e2e | Tested | GitHub 上的 Mock 浏览器全回归及工作台专项。 |
| release-artifact | Tested | 原作业被取消。12 月 13 日恢复该作业后成功，原 CI 运行最终为 success。 |
| deploy build / deploy | Production Verified | 此前部署任务两个作业均成功，公网健康版本与上面 SHA 一致。 |

[GitHub CI 与作业日志](https://github.com/stellanzhu-opt/Oweline/actions/runs/48598662276) · [部署日志](https://github.com/stellanzhu-opt/Oweline/actions/runs/48599869951) · [线上健康](https://www.oweline.com/api/health)

GitHub 制品封装 `oweline-candidate-b845624d41ab3a752fa5b2c1d9f0cf61e3fe889b` 的元数据 SHA-256 为 `2d5974f85e3b78b8c0a9b829237a2de1e89102358c2226d7c46884e89699caad`，此值对应 GitHub 封装。封装截至 2026-12-20 12:20（Asia/Shanghai）有效。[制品](https://github.com/stellanzhu-opt/Oweline/actions/runs/48598662276/artifacts/16656066376)

上表仅认证已发布的基线 SHA。前端与审查整改候选通过 `release/frontend-alignment-2026-12` 分支和对应 PR 的检查记录维护。
