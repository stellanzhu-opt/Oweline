# Oweline 审核前公网部署手册

> 目标形态：阿里云 ECS（Alibaba Cloud Linux 3.2104 LTS，美国弗吉尼亚，2vCPU/2GiB/40GiB/1Mbps）+ **同机自建 PostgreSQL 16** + Cloudflare 代理 + Nginx + systemd Web/Worker。
>
> 本手册只准备配置与部署产物。购买 OSS、修改 DNS、公开部署、启用 Creem live key、真实收费或自动催收，必须另行确认。RDS 暂缓购买，理由与取舍见第 10 节。

## 1. 架构

```text
Cloudflare (DNS/CDN/WAF)
        │ HTTPS + Origin Certificate
        ▼
Nginx 公网 443（Cloudflare Origin 证书，Cloudflare 代理回源）
        │ proxy_pass
        ▼
Next.js Web 127.0.0.1:3000 (systemd)
        ├── PostgreSQL 16 (127.0.0.1:5432, same host)
        └── Creem / Stripe / Resend / Google / Cloudflare

Worker (systemd) ──HTTP──> 127.0.0.1:3000/api/cron/*
```

- Web 不监听公网，只监听 `127.0.0.1:3000`。
- Worker 不直连数据库；它用 `CRON_SECRET` 调用本机 cron 路由。
- Nginx 拒绝公网访问 `/api/cron/*` 与 `/api/dev/*`。
- PostgreSQL 只监听 `127.0.0.1`；安全组与 firewalld 都不开放 5432。

## 1.1 地区与版本矩阵

| 资源 | 必须使用的地区 | Region ID | 网络/版本要求 |
|---|---|---|---|
| ECS | 美国（弗吉尼亚） | `us-east-1` | Alibaba Cloud Linux 3.2104 LTS；2vCPU/2GiB；ESSD Entry 40GiB；1Mbps；已开启 Swap |
| PostgreSQL 16 | 同 ECS 主机（美国弗吉尼亚） | `us-east-1` | 自建实例；仅监听 `127.0.0.1`；PGDG `pgdg-16` 仓库安装；不使用 RDS |
| OSS | 美国（弗吉尼亚） | `us-east-1` | Bucket 私有；公网 `oss-us-east-1.aliyuncs.com`；内网 `oss-us-east-1-internal.aliyuncs.com` |

> OSS 尚未创建，**当前只能确认配置模板要求 us-east-1，不能确认控制台实际值**。创建后必须逐项记录 region、ACL 与生命周期，并与 Privacy/DPA 的“美国弗吉尼亚”表述核对；任何一项不在弗吉尼亚，都不能宣称法律文档已一致。

### PostgreSQL / OSS 核对项

PostgreSQL（自建，同机）：

- 版本固定为 16；安装来源为官方 PGDG `pgdg-16` yum 仓库（Alibaba Cloud Linux 3 与 RHEL 8 兼容）。
- `listen_addresses = '127.0.0.1'`；`pg_hba.conf` 只允许回环地址；安全组不得放行 5432。
- 记录 `max_connections`、`shared_buffers`、`DB_POOL_MAX` 与实际 `pg_stat_activity` 连接数。
- 备份：`pg_dump` 加密后上传私有 OSS；**没有 WAL 归档之前不得宣称支持 PITR**。

OSS：

- Bucket Region 必须是 US (Virginia) / `us-east-1`。
- 使用内网 endpoint `oss-us-east-1-internal.aliyuncs.com` 供 ECS 下载制品与上传备份。
- Bucket 必须为私有 ACL；建议开启版本控制、服务端加密和生命周期。
- GitHub Actions RAM 用户只允许写 `oweline/releases/*`；ECS 不保存长期 OSS Key。

OSS：

- Bucket Region 必须是 US (Virginia) / `us-east-1`。
- 使用内网 endpoint `oss-us-east-1-internal.aliyuncs.com` 供 ECS 下载制品。
- Bucket 必须为私有 ACL；建议开启版本控制、服务端加密和生命周期。
- GitHub Actions RAM 用户只允许写 `oweline/releases/*`；ECS 不保存长期 OSS Key。

## 2. 产物清单

| 产物 | 用途 |
|---|---|
| `deploy/systemd/oweline-web.service` | production Web |
| `deploy/systemd/oweline-worker.service` | 独立 Worker |
| `deploy/systemd/oweline-worker-health.{service,timer}` | Worker 心跳检查 |
| `deploy/nginx/oweline.conf` | HTTPS、代理头、缓存、限流、cron 拒绝 |
| `deploy/logrotate/oweline-nginx` | Nginx 日志轮转 |
| `deploy/journald/oweline.conf` | systemd 日志上限与保留期 |
| `deploy/scripts/install-server.sh` | ECS 首次安装 |
| `deploy/scripts/migrate.sh` | 迁移前备份 + `drizzle-kit migrate` |
| `deploy/scripts/deploy.sh` | 解包、迁移、切换 symlink、健康检查、回滚 |
| `deploy/scripts/rollback.sh` | 切换上一 release |
| `deploy/scripts/smoke-test.sh` | 本机只读冒烟 |
| `deploy/scripts/build-artifact.sh` | CI/本地生成 standalone 产物 |
| `deploy/env/web.env.example` | Web 环境变量模板 |
| `deploy/env/worker.env.example` | Worker 环境变量模板 |
| `.github/workflows/ci.yml` | PR/主干 CI |
| `.github/workflows/deploy.yml` | 人工确认的 production 发布 |
| `deploy/postgres/oweline.conf` | PostgreSQL 16 调优（2C2G 预算档） |
| `deploy/postgres/pg_hba.conf` | 仅回环地址的认证规则 |
| `deploy/scripts/install-postgres.sh` | 安装并初始化 PostgreSQL 16（PGDG） |
| `deploy/scripts/backup-db.sh` | 加密 pg_dump → 私有 OSS |
| `deploy/scripts/verify-backup-restore.sh` | 隔离集群恢复 + 认证解密校验（不连接生产实例） |
| `deploy/scripts/backup-crypto.mjs` | AES-256-GCM 认证加密与 manifest |
| `deploy/scripts/verify-migrations.sh` | 在真实 PG16 临时库上验证全部迁移 |
| `deploy/scripts/apply-creem-dedupe-index.sh` | 真实付款前的 Creem 事件去重约束 |
| `deploy/postgres/proposed/0019_creem_provider_events_dedupe.sql` | 指针文件；实际迁移已登记在 `drizzle/0019_*`，由 `drizzle-kit migrate` 应用 |
| `deploy/systemd/oweline-db-backup.{service,timer}` | 每日备份调度 |
| `deploy/env/backup.env.example` | 备份环境变量模板（不含密钥） |

> 2GiB 机器上**不要运行 `pnpm build` 或 `pnpm dev`**。构建在 GitHub Actions 完成，ECS 只运行 standalone 产物。

## 2.1 环境隔离

| 环境 | 数据库 | 支付/邮件 Key |
|---|---|---|
| 本地开发 | `.pgdata`（PGlite） | mock；认证邮件可 mock |
| CI/自动回归 | 临时 PGlite/测试库 | 仅 mock，不发真实催收或支付 |
| 生产审核 | 同一实例上的独立数据库（如 `oweline_review`） | Creem test key、Stripe test key、Resend test/approved key |
| 生产正式 | 同一实例上的独立数据库（如 `oweline_prod`） | Creem live key、Stripe live key、Resend live key |

不要复用数据库、`AUTH_SECRET`、`ENCRYPTION_KEY`、`CRON_SECRET` 或第三方 Key。

## 3. 审核阶段环境

### 3.1 运行开关

| 变量 | 审核阶段 | 说明 |
|---|---|---|
| `PUBLIC_CHECKOUT_ENABLED` | `false` | 普通访客不能打开 Creem Checkout |
| `BUSINESS_SEND_ENABLED` | `false` | 催收/审批/周报/出站 Webhook/Telegram/Slack 全部暂停 |
| `BILLING_SELF_SERVE_*` | `off` | 升降级/换周期未验证前关闭 |
| `GMAIL_SEND_ENABLED` / `GRAPH_SEND_ENABLED` / `SMTP_SEND_ENABLED` / `BYO_ESP_ENABLED` | `false` | 审核阶段不开放额外发送通道 |
| `STRIPE_EXPECT_LIVEMODE` | `false` | 只接受 Stripe test-mode 受限密钥与事件 |

认证邮件（注册验证码、密码重置）不受 `BUSINESS_SEND_ENABLED` 影响。

### 3.2 审核阶段站点状态

- 开放注册 + 14 天试用。
- 定价页可见，账单页显示“审核后开放订阅”。
- 普通用户 Checkout API 返回 `403 checkout_disabled`。
- 内部测试用户由 `BILLING_BETA_USERS` 白名单控制；管理员仍受平台保护，不能自助购买。
- 不产生真实扣款、不发送催收邮件、不触发客户出站 Webhook。

### 3.3 Creem 审核通过后

1. 切换 `CREEM_API_BASE=https://api.creem.io`、`CREEM_API_KEY=creem_<live token>`、六个 live product ID、live webhook secret。
2. 管理员/白名单完成受控 live 验证。
3. 设置 `PUBLIC_CHECKOUT_ENABLED=true`。
4. 完成 Resend 书面批准、法律保留期/跨境机制、备份恢复、监控告警后，再设置 `BUSINESS_SEND_ENABLED=true`。

## 4. 域名与外部回调

| 项目 | 正式值 |
|---|---|
| 主站 | `https://www.oweline.com` |
| Apex | `https://oweline.com` 301 → `https://www.oweline.com` |
| `NEXT_PUBLIC_APP_URL` | `https://www.oweline.com` |
| `AUTH_URL` | `https://www.oweline.com` |
| `AUTH_TRUST_HOST` | `true` |
| `TRUST_PROXY_HEADERS` | `1` |
| `TURNSTILE_EXPECTED_HOSTNAME` | `www.oweline.com` |
| `AUTH_FROM` | `Oweline <no-reply@auth.oweline.com>` |
| `RESEND_FROM` | `Oweline <billing@oweline.com>` |
| `RESEND_DOMAIN_REGION` | `us-east-1` |
| Google 登录 Redirect URI | `https://www.oweline.com/api/auth/callback/google` |
| Gmail send-only Redirect URI（关闭） | `https://www.oweline.com/api/mail/google/callback` |
| Microsoft Graph Redirect URI（关闭） | `https://www.oweline.com/api/mail/microsoft/callback` |
| 审计 OAuth Redirect URI（如启用） | `https://www.oweline.com/api/audit/oauth/callback` |
| Stripe Connect OAuth Redirect URI | `https://www.oweline.com/api/stripe/oauth/callback` |
| Creem Webhook | `https://www.oweline.com/api/webhooks/creem` |
| Resend Webhook | `https://www.oweline.com/api/webhooks/resend` |
| Stripe 租户 Webhook | `https://www.oweline.com/api/webhooks/stripe/connect/{connectionId}` |
| Stripe 平台 Webhook（旧平台计费） | `https://www.oweline.com/api/webhooks/stripe/platform` |

所有 OAuth/Checkout/Webhook 回调和站点链接必须使用 `https://www.oweline.com`。`auth.oweline.com` 仅用于 Resend 认证邮件发件域，不是站点 origin，也不作为 OAuth 回调主机。

Stripe 平台 Webhook 仅在仍保留旧平台 Stripe 订阅时需要；当前 SaaS 订阅以 Creem 为准，审核阶段不要注册。

## 5. 首次安装

以下命令需要你明确批准后执行。

### 安全组与防火墙

- 入站 443：仅 Cloudflare 公布的 IPv4/IPv6 段；可选启用 Cloudflare Authenticated Origin Pulls。
- 入站 80：仅 Cloudflare（如启用 HTTP→HTTPS 跳转）；否则关闭。
- 入站 22：仅管理员固定 IP；使用密钥登录，禁用密码。
- 入站 3000/3001/5432：全部禁止。
- 出站：443（Creem/Stripe/Resend/Google/Cloudflare）、53 DNS、8080（OSS 内网 endpoint）。
- **不开放 5432**：PostgreSQL 只监听回环地址，安全组与 firewalld 都不放行。
- OSS 没有 ECS 安全组入站概念；ECS 出站需允许 OSS 弗吉尼亚内网 VIP 段，并通过 RAM/presigned URL 授权。

```bash
sudo bash deploy/scripts/install-server.sh
sudo install -d -m 750 -o oweline -g oweline /etc/oweline
sudo install -m 600 deploy/env/web.env.example /etc/oweline/web.env
sudo install -m 600 deploy/env/worker.env.example /etc/oweline/worker.env
sudo install -m 600 deploy/env/backup.env.example /etc/oweline/backup.env
# 编辑 /etc/oweline/web.env 与 worker.env，填入本地 PostgreSQL、Resend、Turnstile、Creem test 等真实值
# 编辑 /etc/oweline/backup.env，填入 OSS bucket、备份账号与告警 webhook

# 备份解密口令：生成后立即存入密码管理器，它不在任何备份里
sudo bash -c 'umask 077; openssl rand -base64 48 > /etc/oweline/backup.key'
sudo chmod 600 /etc/oweline/backup.key
```

Cloudflare Origin Certificate 放到：

```text
/etc/nginx/ssl/oweline-origin.pem
/etc/nginx/ssl/oweline-origin.key
```

然后：

```bash
sudo nginx -t
sudo systemctl enable --now nginx
sudo systemctl enable oweline-web oweline-worker
```

### 安装 PostgreSQL 16

```bash
# 数据库密码只从受保护文件或交互输入读取，绝不出现在命令行参数里
sudo bash -c 'umask 077; head -c 24 /dev/urandom | base64 | tr -dc "A-Za-z0-9" > /root/pg.pass'
sudo OWELINE_DB_PASSWORD_FILE=/root/pg.pass /opt/oweline/bin/install-postgres.sh
# 通过标准：输出中 5432 只监听 127.0.0.1；ss -lntp | grep 5432 没有非回环地址
```

> `/root/pg.pass` 里的密码还要写进 `/etc/oweline/web.env` 的 `PGPASSWORD`（同样 0600），并离线保存到密码管理器。

安装脚本会：安装 PGDG `pgdg-16`、初始化 `/var/lib/pgsql/data`、写入 `deploy/postgres/oweline.conf` 与 `deploy/postgres/pg_hba.conf`、创建 `oweline` 角色与 `oweline` 数据库，并在最后校验监听地址。脚本不会写入任何放行 5432 的防火墙规则。

## 6. 数据库迁移与首次管理员

PostgreSQL 16 安装完成、`/etc/oweline/backup.key` 就位并完成一次恢复演练后再执行。迁移脚本会先尝试 `pg_dump`，再运行 `drizzle-kit migrate`。

```bash
sudo bash -c 'set -a; source /etc/oweline/web.env; set +a; MIGRATION_DIR=/opt/oweline/current /opt/oweline/bin/migrate.sh'
# 管理员密码通过受保护文件提供，不出现在命令行里
sudo install -m 600 /dev/null /root/admin.pass && sudo bash -c 'umask 077; head -c 24 /dev/urandom | base64 | tr -dc "A-Za-z0-9" > /root/admin.pass'
sudo bash -c 'set -a; source /etc/oweline/web.env; set +a; ADMIN_EMAIL=admin@oweline.com ADMIN_PASSWORD_FILE=/root/admin.pass node /opt/oweline/current/scripts/create-admin.mjs'
```

管理员创建脚本不输出密码；请使用强随机密码并保存到密码管理器。

## 7. 发布与回滚

### 发布

1. GitHub Actions `CI` 全绿。
2. 手动运行 `Deploy (manual)`，`confirm=deploy`，通过 `production` Environment 审批。
3. Runner 构建 standalone 产物，上传到同地域 OSS（`oss-us-east-1`），再用 `ossutil sign` 生成 1 小时内有效的**内网 endpoint** 下载 URL。
4. Runner 只通过 SSH 执行 `/opt/oweline/bin/deploy.sh`；ECS 从 `oss-us-east-1-internal.aliyuncs.com` 下载制品，不走公网 `scp`。
5. 部署脚本先校验 SHA256、备份、迁移、切换 symlink、启动 Web、健康检查、启动 Worker。

> 制品传输只走 OSS 内网 endpoint。GitHub Actions 到 OSS 使用公网 endpoint 上传；ECS 下载使用 `oss-us-east-1-internal.aliyuncs.com`，不消耗 ECS 1Mbps 公网带宽。

### OSS 前置条件

- OSS Bucket 必须在美国弗吉尼亚（`us-east-1`），私有 ACL，建议开启版本控制与生命周期。
- GitHub Actions 使用最小权限 RAM 用户，仅允许 `oss:PutObject` 到 `oweline/releases/*`；不要把长期 AccessKey 放到 ECS。
- ECS 安全组出站需允许 OSS 弗吉尼亚内网 VIP 段：`100.115.60.0/24`、`100.99.100.0/24`、`100.99.101.0/24`、`100.99.102.0/24`。
- 更严格的替代方案：给 ECS 绑定只读 OSS RAM Role，并让部署脚本用 `ossutil cp oss://...` 直接下载；当前工作流使用短时 presigned URL，避免在 ECS 保存 OSS Key。

GitHub Actions 使用的 ECS 账号建议是独立部署账号，并仅授予以下 sudo 权限：

```text
oweline-deploy ALL=(root) NOPASSWD: /opt/oweline/bin/deploy.sh
```

不要让该账号拥有通用 root shell 或数据库写权限；运行时密钥只从 `/etc/oweline/*.env` 读取。

### 回滚

```bash
sudo /opt/oweline/bin/rollback.sh
```

回滚只切换代码 release。数据库迁移是前向的；若迁移不兼容，必须使用部署前备份（`/var/lib/oweline/backups` 或 OSS 中的加密 dump）恢复数据，不能只回滚代码。当前没有 WAL 归档，**不提供时间点恢复**。

## 8. 验收

```bash
sudo /opt/oweline/bin/check-instance.sh
sudo /opt/oweline/bin/smoke-test.sh
```

通过标准：

- `check-instance.sh` 显示 `region=us-east-1`、2 vCPU、约 2GiB 内存、40GiB 系统盘、Swap 已启用。
- `/api/health` 返回 200 且 `db=ok`。
- 首页、定价、登录 200。
- 直接访问 `/api/cron/dunning` 无 secret 返回 401。
- Web/Worker/Nginx systemd 均 active。
- Worker 心跳不超过 5 分钟。
- `oweline-worker-health.timer` 为 active。
- `PUBLIC_CHECKOUT_ENABLED=false` 时普通用户 Checkout 403。
- `BUSINESS_SEND_ENABLED=false` 时审批/催收/Webhook/通知不发送，认证邮件仍可发送。
- Cloudflare SSL Full (strict)、Apex 301、`/_next/static` 缓存命中。
- 加密备份/恢复演练、日志轮转、磁盘/内存/带宽告警均完成。

## 9. 上线前阻断项

- PostgreSQL 16 尚未在目标主机上安装，备份/恢复演练未完成；WAL 归档与时间点恢复未验证（不得宣称 PITR）。
- 法律文档托管商/子处理者/数据地区/保留期仍是占位；SCC/UK Addendum/TIA 未执行。
- Resend 书面用途确认、Creem 软件类目确认未取得。
- 生产管理员尚未创建。
- Cloudflare Origin 证书、DNS、Turnstile、Google 回调、Creem/Resend Webhook 未配置。
- 2C2G/1Mbps 压测与 Cloudflare 缓存命中率未验收。
- `provider_events` Creem 部分唯一索引 migration 未获批准（单实例当前有应用层兜底，多实例前必须补）。
- 邮件正文/安全事件/provider_events 保留期清理任务尚未实现。

## 10. 预算方案：同一台 ECS 运行 PostgreSQL 16（暂缓购买 RDS）

审核阶段流量低、数据量小，RDS 的最低规格仍然是一笔固定月费，而 40 GiB 系统盘还有大量空闲空间；同机 PostgreSQL 让数据库的增量现金成本降为零，代价是单点故障、无高可用、没有 PITR。

**本节所有数字都是估算，不是实测结论。生产用户尚未进入之前，任何材料都不得写“2 GiB 足够”。** 容量结论只能来自第 10.9 节的验收输出，且必须在首批真实用户进入并运行满 7 天之后复评。

### 10.1 拓扑

```text
Cloudflare (DNS/CDN/WAF)
        │ HTTPS + Origin Certificate
        ▼
Nginx 公网 443 (Alibaba Cloud Linux 3，Cloudflare Origin 证书)
        │ proxy_pass
        ▼
Next.js Web 127.0.0.1:3000 (systemd) ──┐
                                        ├── PostgreSQL 16 127.0.0.1:5432
Worker (systemd) ──HTTP──> /api/cron/* ┘   （同一台 ECS）
```

- PostgreSQL 只监听 `127.0.0.1`，安全组不开放 5432；Web 与 Worker 都在同一台机器上，不产生公网数据库流量。
- Worker 不直连数据库：`scripts/worker.mjs` 只用 `CRON_SECRET` 调本机 HTTP 路由。

### 10.2 成本（不假设 ECS 已采购）

| 项目 | 当前状态 | 计费口径 | 现金成本 |
|---|---|---|---|
| ECS 2vCPU/2GiB/ESSD Entry 40GiB/1Mbps | **尚未采购**，规格已按学生优惠锁定 | 包年 / 包月 / 按量三种口径不同，以控制台实际报价为准 | **待填** |
| OSS 弗吉尼亚私有 Bucket（备份 + 制品） | 尚未创建 | 存储 GB-月 + 请求次数；ECS 通过 `oss-us-east-1-internal.aliyuncs.com` 内网 endpoint 访问，不产生公网流量费 | **待填**（数据量在 GB 级、请求每天几十次，通常为最小计费档） |
| RDS PostgreSQL | **不采购** | — | 0 |
| 阿里云 Swap | 随 ECS | 随 ECS | 含在 ECS |
| Cloudflare DNS/CDN/WAF/Turnstile | 已选型 | 免费或付费计划 | 以实际计划为准 |
| 域名 `www.oweline.com` | 已申请 | 年费 | 已发生 |
| Resend | 审核阶段用量极低 | 按封计费 | 按量 |
| Creem | 审核通过后 | 订阅抽成 | 按量 |
| GitHub 私有仓库 + Actions | 尚未创建 | 私有仓库免费档足够 | 0 |

结论：单机方案相对「RDS + OSS」的增量现金成本为 **0 元**，唯一新增计费项是**一个私有 OSS Bucket**（存储费以 GB-月计，请求数以每天几十次计）。请在控制台记录 OSS 的实际单价后再回填本表。

### 10.3 内存：怎么量，不要靠把 RSS 相加

**不能把各进程 RSS 相加当作物理内存占用**：PostgreSQL 的 `shared_buffers` 是共享内存，多个 backend 的 RSS 都包含这同一份页，反复相加会高估；而 Linux 的 page cache 不计入 RSS 却真实占用可用内存；V8 的 `--max-old-space-size` 是 old-space 上限，不是进程 RSS。

因此本方案不给出「合计 X MB」的结论，改为给出**必须采集的指标**与**告警阈值**：

| 观察对象 | 指标 | 采集位置 | 告警阈值 |
|---|---|---|---|
| 整机可用内存 | `MemAvailable` | `/proc/meminfo` | < 300 MB |
| Swap | `SwapTotal` / `SwapFree`、换页速率 `si`/`so` | `/proc/meminfo`、`vmstat 1 5` | `si`/`so` 持续 > 0 即告警（PostgreSQL 换页比缺内存更糟） |
| OOM | 内核 OOM 记录 | `dmesg -T \| grep -i "out of memory"`、`journalctl -k` | 出现任意一条 = 阻断项 |
| 内存压力 | PSI | `/proc/pressure/memory` | `some avg60 > 5` |
| Web 进程 | RSS（趋势值，不做求和） | `ps -o rss= -p <pid>` | 稳态 > 700 MB 持续 10 分钟 |
| PostgreSQL | 整体 RSS + `pg_stat_activity` 连接数 | `ps`、`psql` | backend 数 > `DB_POOL_MAX` |
| 缓存 | `Cached` / `Buffers` | `/proc/meminfo` | 仅记录趋势 |

参数起点（未实测，可调）：

| 参数 | 起点值 | 说明 |
|---|---:|---|
| `shared_buffers` | 128 MB | 共享内存，只存在一份，不随连接数线性增长 |
| `max_connections` | 20 | 上限约束；每个 backend 另有独立私有内存 |
| `work_mem` | 2 MB | 每个 backend 每个排序/哈希节点都可能分配到它 |
| `maintenance_work_mem` | 32 MB | autovacuum/vacuum 峰值 |
| `DB_POOL_MAX` | 5 | 应用连接池上限 |
| Web `--max-old-space-size` | 640 | V8 old-space 上限，**不是** RSS 上限 |
| `vm.swappiness` | 10 | Swap 仅作 OOM 兜底 |

### 10.4 连接池、并发与锁

- **只有 Web 连库**。Worker 是 HTTP 调度器，不导入数据库模块，自身 DB 连接数为 0。
- 连接池：`postgres-js` 的 `max` = `DB_POOL_MAX`（默认 10，本方案必须显式设为 5），实现见 `src/db/index.ts` 的 `poolSize()`。
- 后端上限：PostgreSQL `max_connections=20`（含 2 个 superuser 预留）。最坏情况 20 个 backend 各自的私有内存叠加，必须靠池上限 + Nginx 限流避免发生。
- 并发写：催收事件用 `status` 条件更新 + 进程内 `withOrgCycleLock` 串行化；**没有** `SELECT ... FOR UPDATE SKIP LOCKED`，也没有跨实例协调。单实例安全。
- 事务：`db.transaction` 只在单个连接内使用，与本机 PostgreSQL 的 READ COMMITTED 语义匹配。
- 限流：`rate_limit_buckets` 走数据库 upsert（`INSERT ... ON CONFLICT ... RETURNING`），是最高频的写路径。
- 迁移：`drizzle-kit migrate` 独占连接；`deploy.sh` 在迁移前会先停掉 Web 与 Worker。

### 10.5 关闭业务发送后的数据库行为（含 Worker 触发的负载）

Worker 本身不连库，但它**触发的每个 cron 路由都在 Web 进程内执行**，因此这部分负载必须计入 Web 的连接池、事务量与 WAL 写入：

| 任务 | 触发 | `BUSINESS_SEND_ENABLED=false` 时是否查库 | 备注 |
|---|---|---|---|
| `/api/cron/dunning` | Worker 每小时一次 | **不查库**（`runDunningCycle` 在函数开头返回，0 次查询） | 仍会消耗一次 HTTP 调用与连接检查 |
| `/api/cron/reconcile` | 每日 03:00 UTC | **查库** | 遍历 orgs 与 stripe_connections；审核阶段连接数极少 |
| `/api/cron/audit-cleanup` | 每日 03:30 UTC | **查库** | 删除过期审计报告 |
| `runWeeklyDigests()` | 随 dunning 调用 | 不查库（提前返回） | — |
| `deliverPendingWebhooks()` | 随 dunning 调用 | 不查库（提前返回） | — |
| `refreshPendingSendingDomains()` | 随 dunning 调用 | **查库**，且可能调用邮件服务商域名接口 | 审核阶段 `email_sender_domains` 通常为空，开销≈0；若存在残留 pending 行会持续产生外部请求，需清理 |
| `releaseExpiredDomainReservations()` | 随 dunning 调用 | **查库**，可能撤销服务商侧 sending key | 同上 |
| `/api/health` | Cloudflare / 监控探测 | **查库**（`select 1`） | 高频探活是持续的连接与 WAL 写入来源 |
| 用户请求 | 真实流量 | 查库 | 真正的负载来源 |

观测手段（用于验收与上线后巡检）：

```sql
-- 每个任务前后的事务增量（取差值即可）
select xact_commit, xact_rollback, tup_inserted, tup_updated, blks_read, blks_hit
from pg_stat_database where datname = current_database();
```

### 10.6 PostgreSQL 16 兼容性：必须在真实实例上验证

迁移用到的特性：`gen_random_uuid()`（PG13 起内置，**不需要 pgcrypto**）、`jsonb`、`uuid`、`ALTER TYPE ... ADD VALUE`（PG12+ 支持 `BEFORE`）、`ON CONFLICT`、`INSERT ... ON CONFLICT ... RETURNING`、`UPDATE ... FROM`。未使用 `pgvector`、`ltree`、`citext`、部分索引、生成列 —— 不需要任何扩展。

两条已从源码确认、必须实测验证的风险：

1. **drizzle 把所有待执行迁移放进同一个事务**（依据 `node_modules/drizzle-orm/pg-core/dialect.js` 的 `session.transaction`）。因此迁移文件里不能使用 `CREATE INDEX CONCURRENTLY`；并且任意一条语句失败会让全部迁移一起回滚——好处是不会出现半迁移状态，代价是必须一次跑通。
2. `ALTER TYPE ... ADD VALUE` 在事务块内不能立即使用新值。当前迁移没有向使用 `dunning_status` 新枚举值的表插入数据，因此风险较低，但**仍未在真实 PG16 上验证过**。

因此新增了两个必须执行的验收脚本：

```bash
# 在真实 PostgreSQL 16 上跑完 20 个迁移，并断言表、枚举与迁移计数
sudo /opt/oweline/bin/verify-migrations.sh --release-dir /opt/oweline/current
# 通过：applied == 文件数；users/orgs/plans_billing/provider_events/... 全部存在；
#       dunning_status 枚举包含 pending/approved/sending/sent/partially_sent/paused/failed/cancelled/skipped；
#       脚本结束后临时库与临时角色被删除
```

> 本机（Windows）没有可用的 PostgreSQL 16：Docker 守护进程未运行、WSL 无访问权限，因此**上面的验证尚未执行**，必须在 ECS 上执行并保存输出。这条命令通过之前，不得声称「迁移已在 PG16 上验证」。

安装来源固定为官方 PGDG yum 仓库 `EL-8-x86_64`（Alibaba Cloud Linux 3 与 RHEL 8 兼容），`deploy/scripts/install-postgres.sh` 使用 `--enablerepo=pgdg-16` 并 `dnf module disable postgresql`。

### 10.7 磁盘与 WAL 预算（修正：`max_wal_size` 不是 WAL 磁盘硬上限）

`max_wal_size` 只是 **checkpoint 的目标水位**，不是磁盘上限。WAL 实际占用取决于 checkpoint 周期、长事务、`wal_keep_size`、复制槽、归档失败的积压等；一次长事务或归档中断都可能让 `pg_wal` 显著超过 `max_wal_size`。因此预算里必须为 WAL 留出弹性空间，并用实际目录大小监控。

| 用途 | 预算 | 说明 |
|---|---:|---|
| OS + Node 22 + Nginx | 4–6 GB | Alibaba Cloud Linux 3 最小化 |
| Swap 文件 | 2–4 GB | 控制台已开启 |
| PostgreSQL 数据目录 | 初期 <1 GB；按 8 GB 规划 | 62 张表；账单/审计/`provider_events` 是主要增长项 |
| `pg_wal` | **目标 ≤512 MB，告警线 1.5 GB，硬上限 2 GB** | 目标值来自 `max_wal_size=512MB`；**实际占用必须实测**，长事务/归档积压时可能翻倍 |
| WAL 归档目录（启用归档后） | 1–3 GB | 归档积压期间的中间文件；未配置归档前为 0 |
| 本地加密备份 | <1 GB（14 份 × 5–60 MB） | `BACKUP_RETENTION_DAYS=14` |
| Release 目录 | ~750 MB（保留 3 份） | `deploy.sh` 自动清理旧 release |
| journald | ≤1 GB | `deploy/journald/oweline.conf` |
| Nginx 日志 | 14 天轮转，通常 <200 MB | `deploy/logrotate/oweline-nginx` |
| 合计 | 12–20 GB | 磁盘 70%（28 GB）告警 |

WAL 与磁盘监控（写入巡检脚本）：

```bash
# pg_wal 实际大小（不是配置值）
du -sh /var/lib/pgsql/data/pg_wal
psql "$DATABASE_URL" -c "select sum(size) as wal_bytes, count(*) as segments from pg_ls_waldir()"
# 归档积压（启用 WAL 归档后）：最老未归档文件
ls -1t /var/lib/pgsql/data/pg_wal/archive_status/*.ready 2>/dev/null | tail -n1
# 磁盘
df -h /
```

阈值：`pg_wal` > 1.5 GB 告警、> 2 GB 必须处理；根盘 > 70% 告警。

### 10.8 备份、恢复与「不宣称 PITR」

**加密与完整性**：备份容器使用 **AES-256-GCM**（认证加密），由 `deploy/scripts/backup-crypto.mjs` 实现；密钥经 scrypt 从 `/etc/oweline/backup.key` 派生；每个容器附带一份 manifest，记录容器摘要、明文摘要、字节数与 keyId。

- **不能用「文件大小一致」证明备份完整**：AES-GCM 的认证标签在解密时校验，容器被截断或篡改会直接失败；manifest 另外校验容器摘要与明文摘要。
- **上传后回读校验**：`backup-db.sh` 上传后会把 OSS 上的对象重新下载，并用 manifest 校验通过才判定成功。
- **隔离恢复**：`verify-backup-restore.sh` 不会连接生产实例。它在独立的数据目录、独立端口（55432）、`listen_addresses=''` 的临时集群里恢复，然后做行数校验，最后销毁该集群；脚本会断言临时端口与临时目录都不同于生产值。
- **离线密钥恢复演练**：`--key-file` 可以指向从密码管理器导出的离线密钥文件，用于验证「只有离线密钥也能解开备份」。

```bash
# 日常备份
sudo systemctl start oweline-db-backup.service
cat /var/lib/oweline/backup-status/last-backup.json     # ok=true，含 manifest 摘要

# 从 OSS 拉取、校验并恢复到隔离集群
sudo /opt/oweline/bin/verify-backup-restore.sh --from-oss

# 离线密钥恢复演练（密钥从密码管理器导出到 0600 文件）
sudo /opt/oweline/bin/verify-backup-restore.sh --from-oss --key-file /root/offline/backup.key
```

密钥责任划分：

| 密钥 | 位置 | 是否在数据库备份内 | 恢复要求 |
|---|---|---|---|
| `/etc/oweline/backup.key` | ECS 0600 文件 | 否 | 必须离线保存在密码管理器，丢失即所有备份不可读 |
| `ENCRYPTION_KEY` | `/etc/oweline/web.env` 0600 | 否 | BYO Stripe 密钥、发信域密钥等字段是应用层加密，恢复时必须同时恢复 |
| `CRON_SECRET` / `AUTH_SECRET` | `/etc/oweline/*.env` | 否 | 恢复后重新生成或从密码管理器取回 |

**明确不宣称**：当前没有 WAL 归档，因此**不支持 PITR**。在 `archive_mode=on` + `archive_command` 指向 OSS、并且完成一次「归档 → 恢复到指定时间点」的演练之前，对外表述不得出现 PITR / 秒级恢复 / 任意时间点恢复。

### 10.9 上线前验收（Linux）：命令与通过标准

所有命令都不把数据库密码写在命令行里：密码放在 `/etc/oweline/web.env` 的 `PGPASSWORD`，脚本通过环境变量使用。下面出现的 `psql "$DATABASE_URL"` 需要先加载环境：

```bash
sudo bash -c 'set -a; source /etc/oweline/web.env; set +a; psql "$DATABASE_URL" -c "select 1"'
```

```bash
# 1. 实例与资源
sudo /opt/oweline/bin/check-instance.sh
# 通过：region=us-east-1；vcpu=2；内存 ≈2048MB；Swap 已启用；根盘 ≈40GB

# 2. 安装 PostgreSQL 16（密码走受保护文件或交互输入，不进 argv）
sudo OWELINE_DB_PASSWORD_FILE=/root/pg.pass /opt/oweline/bin/install-postgres.sh
# 通过：输出中 5432 只监听 127.0.0.1；ss -lntp | grep 5432 没有非回环地址

# 3. 安全组：5432 未开放
# 通过：控制台入方向无 5432；firewalld 无 5432 放行

# 4. 真实 PG16 上验证全部迁移（临时库，不碰生产库）
sudo /opt/oweline/bin/verify-migrations.sh --release-dir /opt/oweline/current
# 通过：applied == 迁移文件数；关键表存在；dunning_status 枚举值齐全；临时库被清理

# 5. 迁移生产库
sudo bash -c 'set -a; source /etc/oweline/web.env; set +a; MIGRATION_DIR=/opt/oweline/current /opt/oweline/bin/migrate.sh'
# 通过：输出 "migrations complete"，无 ERROR

# 6. 应用侧
sudo systemctl restart oweline-web
curl -fsS http://127.0.0.1:3000/api/health
# 通过：200 且 db=ok

# 7. 连接数：区分应用连接、后台进程与运维连接
# 7a 应用连接（postgres-js 池）
psql "$DATABASE_URL" -c "
select usename, datname, application_name, state, count(*)
from pg_stat_activity
where backend_type = 'client backend' and usename = 'oweline' and datname = 'oweline'
group by 1,2,3,4;"
# 通过：应用连接数 ≤ DB_POOL_MAX（≤5）
# 7b 后台/系统进程（不是应用连接）
psql "$DATABASE_URL" -c "select backend_type, count(*) from pg_stat_activity group by 1;"
# 通过：client backend 只有第 7a 的应用连接 + 本次运维 psql；其余是
#       checkpointer / walwriter / autovacuum launcher / background worker 等集群自带进程
# 7c 运维连接（脚本结束后应归零）
psql "$DATABASE_URL" -c "
select pid, usename, application_name, client_addr, state
from pg_stat_activity
where backend_type = 'client backend' and application_name = 'psql';"
# 通过：脚本执行完毕后无残留 psql 会话

# 8. 整机内存与 Swap（不要用 RSS 求和代替）
free -m; vmstat 1 5; dmesg -T | grep -i 'out of memory' | tail -n3
# 通过：MemAvailable ≥ 300MB；vmstat 的 si/so 接近 0；无 OOM 记录

# 9. WAL 与磁盘
du -sh /var/lib/pgsql/data/pg_wal; df -h /
# 通过：pg_wal < 1.5GB；根盘使用率 < 70%

# 10. 备份（加密 + manifest + 上传后回读校验）
sudo systemctl start oweline-db-backup.service
cat /var/lib/oweline/backup-status/last-backup.json
# 通过：ok=true；manifest 存在；OSS 回读校验通过

# 11. 隔离恢复（不连接生产实例）
sudo /opt/oweline/bin/verify-backup-restore.sh --from-oss
# 通过：认证解密成功；users/orgs/migrations 计数为数字；隔离集群被销毁；生产库未被连接

# 12. 离线密钥恢复演练
sudo /opt/oweline/bin/verify-backup-restore.sh --from-oss --key-file /root/offline/backup.key
# 通过：同 11

# 13. Creem 事件去重约束（接收真实付款前必须完成）
sudo /opt/oweline/bin/apply-creem-dedupe-index.sh
# 通过：索引创建成功；pg_indexes 能查到 provider_events_creem_event_uq

# 14. 冒烟
sudo /opt/oweline/bin/smoke-test.sh
# 通过：全部通过，且未触发任何业务邮件或支付
```

### 10.10 接收真实付款前的 Creem 事件去重：迁移与事件重放验收

**为什么不能拖到多实例阶段**：`provider_events` 原先只有 `("provider_account_id", "provider_event_id")` 唯一索引，而 Creem 事件行不带 `provider_account_id`；PostgreSQL 的唯一索引中 NULL 互不相等，因此**同一个 Creem event id 可以被写入多行**。现有保障只有进程内的 per-event 锁，它只保护单个进程。真实付款开始后，一旦出现重复行，重复发放权益、重复建组织、重复重置用量的风险才真正发生——所以这一约束必须在接受第一笔真实付款之前落地，而不是等到要扩容时。

同时修复了一个会造成事件永久卡死的缺陷：标记行写入成功但业务事务前进程崩溃时，重试会因为「存在未处理的标记」而永远返回 `processing`。现在超过 `CREEM_EVENT_STALE_MS`（默认 10 分钟）的死标记会被回收并重新处理。

**迁移**（已登记进 `drizzle/`，尚未在真实 PostgreSQL 16 上执行）：

- 迁移已登记在 `drizzle/0019_creem_provider_events_dedupe.sql` 与 `drizzle/meta/_journal.json`（idx 19），由 `drizzle-kit migrate` 自动应用。`deploy/postgres/proposed/0019_*.sql` 只是指针文件，**不在单实例部署路径中执行**。
- 迁移用普通 `CREATE UNIQUE INDEX`：drizzle 把所有迁移放进同一事务，**不能**用 `CREATE INDEX CONCURRENTLY`；`deploy.sh` 会先停 Web/Worker，上线前表很小，因此可接受。DO 块发现重复会 `RAISE EXCEPTION`，**不删除任何数据**。
- 多实例部署前如需在线建索引，可改用 `apply-creem-dedupe-index.sh` 带外执行；单实例不需要。
- 索引定义：`create unique index provider_events_creem_event_uq on provider_events (provider, provider_event_id) where provider = 'creem';`

**事件重放验收（全部通过后才允许开启真实收款）**：

| # | 操作 | 通过标准 |
|---|---|---|
| 1 | 用 Creem 官方测试卡完成一笔测试订阅 | 订单与权益各生成 1 条；`provider_events` 出现 1 行且 `processed_at` 非空 |
| 2 | 原样重放同一 event id | HTTP 200 且返回 `duplicate=true`；`provider_events` 行数不变；`billing_transactions` 不新增 |
| 3 | 用新 event id 重放同一笔交易（模拟 Creem 手工 resend） | 组织数、权益数、用量表均不变化；不重置试用/用量计数 |
| 4 | 并发重放同一 event id 两次 | 数据库唯一索引拦截；最终只有 1 行标记、1 笔交易、1 份权益 |
| 5 | 在写入标记后、执行业务事务前 `kill -9` Web 进程，然后重放该事件 | 重放先返回 `processing`；超过 `CREEM_EVENT_STALE_MS` 后再次重放被正常处理，权益只发一次 |
| 6 | 打开 `PUBLIC_CHECKOUT_ENABLED` 前复查 | `select provider, provider_event_id, count(*) from provider_events group by 1,2 having count(*)>1;` 返回 0 行 |

### 10.11 尚未验证的假设（必须实测后才能下结论）

1. Web 进程在真实流量下的 RSS 与 GC 行为（`--max-old-space-size=640` 不是 RSS 上限）。
2. PostgreSQL 在 3–5 个 backend 时的实际内存与 `pg_wal` 实际大小。
3. 2 vCPU 上 Node 与 PostgreSQL 竞争 CPU 时的 p95 延迟（未做 20–50 并发、5 分钟压测）。
4. `pg_dump` 在真实数据量下的耗时与对线上查询的影响。
5. 20 个迁移在真实 PostgreSQL 16 上的执行结果（`verify-migrations.sh` 尚未执行）。
6. PGDG `pgdg-16` 在 Alibaba Cloud Linux 3 上的依赖完整性。
7. 单机故障后的实际恢复时长（下载 + 解密 + 隔离恢复的完整耗时）。
8. 1 Mbps 带宽下的 HTML 首字节时间与 Cloudflare 缓存命中率。

### 10.12 备选：Neon Free（仅列官方文档已确认的事实）

以下额度与行为来自 Neon 官方 FAQ / Plans 文档（2026-10 更新版本）：免费计划每个项目 100 CU-hours 计算、1 GB Postgres 存储、5 GB 公网传输、6 小时 instant restore（上限 1 GB 变更历史）、1 个手动快照、5 分钟无活动自动缩容到 0（免费计划不可关闭）；计算或传输额度用尽后该项目的 compute 会被挂起直到下个计费周期或升级，数据不会被删除。

**未确认、需要向 Neon 官方核实后才能写进结论的项**（此前版本中的相关断言已撤回）：

- 免费计划是否允许本产品这类**商业用途**——需查 Neon 当前服务条款原文。
- 可选区域列表中**是否存在美国弗吉尼亚（Virginia）**，以及 ECS（阿里云弗吉尼亚）到目标区域的实际时延——需在控制台确认；**若最终选择的区域不是弗吉尼亚，Privacy/DPA 的数据地区表述必须同步修改**。
- 连接方式是否**强制**使用 pooled endpoint——取决于所选区域与计划；本仓库的驱动已设置 `prepare: false`，对 pooled 与直连两种端点都兼容，因此这一点不构成阻塞。

即便上述三项都确认可行，免费计划「额度耗尽即挂起 compute」的语义对真实收款站点仍是不可接受的单点风险。因此结论仍是：**生产用自建 PostgreSQL，Neon 免费额度只用于开发与演示**。

### 10.13 本方案明确不做

- 不购买 ECS / OSS / RDS，不修改 DNS，不公开部署。
- 不启用真实收款，不开启自动催收；`PUBLIC_CHECKOUT_ENABLED=false`、`BUSINESS_SEND_ENABLED=false` 保持默认。
- 不在 ECS 上运行 `pnpm build` 或 `pnpm dev`。
- 不删除数据库数据；所有清理只作用于 release 目录、临时目录与 `oweline_restore_verify*` 临时库。
- 不宣称 PITR、宣称高可用，或在实测之前宣称「2 GiB 足够」。
## 11. 明确不做

本手册不执行：购买 OSS、修改 DNS、公开部署、启用 Creem live key、真实扣款、自动催收、删除数据库、推送 main。
