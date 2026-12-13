# 生产运行验收

| 项目 | 状态 | 证据 |
| --- | --- | --- |
| Web、数据库及实际部署版本 | Production Verified | 公网返回 `b845624d41ab3a752fa5b2c1d9f0cf61e3fe889b`，应用和数据库正常。GitHub 部署 build / deploy 均成功。[健康检查](https://www.oweline.com/api/health) · [部署](https://github.com/stellanzhu-opt/Oweline/actions/runs/48599869951) |
| 加密、篡改拒绝和隔离恢复 | Tested | 第 09 轮隔离 PG16 恢复结果及本次对同一生产提交重新核对的 PG16 作业证据可用。[CI](https://github.com/stellanzhu-opt/Oweline/actions/runs/48598662276) |
| Worker、Cron、资源告警 | Blocked | 现行部署路径已有 smoke test。尚无本次只读现场输出证明最新 Worker 心跳、Cron 单一调度源及告警。 |
| OSS 异地备份 | Blocked | 制品上传记录与加密备份的异地持久化是两项独立证据。待核验备份前缀、ACL、地域、生命周期与从远端恢复。 |
| PITR | Blocked | 尚无 WAL 归档与按时间点恢复的验收记录。 |
| 生产运行开关 | Blocked | 可从源码识别开关与安全默认值。尚无受控方式核对当前 checkout、业务发送、供应商模式、Copilot 和组织白名单实际值。 |

[现行生产手册](../deploy/README.md) 是 ECS 部署和回滚依据，[历史手册](runbook.md) 已标明历史用途。本次没有执行生产发布、迁移、秘密同步、开关写入或 DNS 变更。
