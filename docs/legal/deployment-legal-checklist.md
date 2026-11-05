# 上线部署法律核对清单（内部）

更新：2026-11-04  
用途：部署前核对主体、托管商、数据地区与保留期。公开文档中的事实必须与本清单及已签署文件一致；本清单本身不构成法律意见。

## 1. 已确认的部署事实

| 项目 | 事实 |
|---|---|
| 运营主体 | Oweline，由其开发者——位于中国的独立运营者——运营的个人软件产品 |
| 生产计算 | 阿里云 ECS，美国弗吉尼亚，Alibaba Cloud Linux 3.2104 LTS |
| 生产数据库 | PostgreSQL 16，自建于同一台阿里云 ECS（美国弗吉尼亚），仅监听 127.0.0.1；单实例，无 PITR |
| 备份存储 | 阿里云 OSS（尚未创建，待购买后验收） |
| 边缘网络 | Cloudflare DNS/CDN/WAF，全球边缘节点 |
| 源码/CI | GitHub 私有仓库与 GitHub Actions（待创建） |
| 邮件 | Resend；认证邮件子域 `auth.oweline.com`，业务邮件域 `oweline.com` |
| 支付 | Creem Merchant of Record；审核阶段仅 test API |
| 客户 Stripe | BYO-Key 受限密钥；审核阶段只接受 test-mode key |

## 2. 公开文档占位核对

| 项目 | 当前状态 | 上线前要求 |
|---|---|---|
| 托管商 | Privacy/DPA 已改为阿里云 ECS（自建 PostgreSQL）+ OSS + Cloudflare + GitHub | 由经营者确认描述与合同一致 |
| 数据地区 | 已写明美国弗吉尼亚为主要生产区域；数据库与 ECS 同机，OSS 备份同区 | 确认 ECS/OSS 实际 region 一致 |
| 子处理者 | 已列阿里云、Cloudflare、GitHub、Resend、Creem 等 | 补监控/备份/客服等实际供应商 |
| 跨境机制 | SCC/UK Addendum/TIA 尚未签署 | 律师定稿并归档生效文件（B3） |
| Creem 商户身份 | 文档主体为个人运营者 | 与 Creem 注册资料核对一致（B1） |
| Resend 用途 | AUP 可能限制第三方催收 | 取得书面确认（B5） |
| Creem 类目 | 软件许可/金融服务边界 | 取得书面确认（B6） |
| 备份/恢复 | 单机自建 PG，暂无 WAL 归档 | 每日 AES-256-GCM 认证加密 pg_dump + manifest → 私有 OSS（上传后回读校验）+ 隔离集群恢复演练 + 离线密钥恢复演练；**未完成 WAL 归档与时间点恢复验证前不得宣称支持 PITR**（B4/G5） |

## 3. 保留期建议（待法务确认）

| 数据类别 | 建议值 | 代码/运营要求 |
|---|---:|---|
| 账号与组织数据 | 账号存续期间 + 删除流程 | 删除账号需保留法定例外 |
| 发票/客户/催收数据 | 工作区存续期间 + 删除流程 | 备份保留期需与删除承诺一致 |
| 认证验证码/短票/重置链接 | 10 分钟 / 15 分钟 / 1 小时 | 已实现 |
| 安全事件 | 365 天 | 需新增清理任务 |
| 邮件正文 | 90 天 | 需新增正文清理任务（B7/G2） |
| 投递元数据 | 365 天 | 需新增清理任务 |
| 审计报告 | 30 天 | 已有 cron 清理 |
| 抑制名单 | 永久 | 保持退订有效 |
| 试用台账 | 账号删除后 24 个月 | 需确认并落代码 |
| 支付/账单记录 | 7 年 | 由 Creem/会计要求最终确认 |
| `provider_events` / `webhook_deliveries` | 90 天 | 需新增清理任务 |

## 4. 阻断项

- [ ] B1 主体与 Creem 商户身份一致。
- [ ] B3 SCC/UK Addendum/TIA 已签署并归档。
- [ ] B4 加密 pg_dump 上传 OSS + 隔离恢复演练完成（`verify-backup-restore.sh --from-oss` 通过）；WAL 归档与时间点恢复未验证前，对外不宣称 PITR。
- [ ] B8 真实 PostgreSQL 16 上验证全部迁移完成（`verify-migrations.sh` 通过），本机无法验证，不能以 PGlite 推断代替。
- [ ] B9 接收真实付款前完成 Creem 事件去重唯一索引并通过事件重放验收（见 deploy/README.md 10.10）。
- [ ] `ENCRYPTION_KEY` 与 `/etc/oweline/backup.key` 的离线保管位置已确认（两者都不在数据库备份内）。
- [ ] B5 Resend 书面确认商户自有发票提醒模式。
- [ ] B6 Creem 软件类目书面确认。
- [ ] B7 邮件正文/安全事件/provider_events 清理任务落地。
- [ ] G1 DSAR 邮箱响应流程与 30 日跟踪。
- [ ] G3 退款申请/批准/执行记录。
- [ ] 公开文档中的保留期从建议值改为法务批准值。
