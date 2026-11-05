# ChargeRecover 用户注册与登录方案（V2 · 基于真实代码）

> 日期：2026-10-27
> 定位：在 Perplexity《专业级注册与登录方案》框架上，按当前代码的真实状态校正后的最终实施方案
> 原则：保留原报告的总体架构；只调整与代码现实冲突、或投入产出比不成立的部分
> 状态：方案确认，尚未实施

---

## 0. 一页结论

**目标架构：Google 登录（P1）+ 邮箱密码注册（现有）+ 邮箱验证后才可写操作（现有）+ TOTP 第二因素（现有）+ Passkey（P2）+ 全程不使用手机号。**

与报告的差异只有三处，均为有意选择：

| 主题 | 报告建议 | 本方案 | 理由 |
| --- | --- | --- | --- |
| 邮箱验证方式 | 6 位验证码为主 | **保留链接 + POST 确认**，验证码仅作为后续可选补充 | 现有实现已是"GET 渲染确认页、POST 消费 token"，已解决报告担心的链接预取问题；改验证码需新增 challenge 表、重发冷却、尝试计数，收益不足以覆盖成本 |
| 注册流程 | 邮箱 → 验证码 → 设密码 → 建组织 | **保留现有原子事务**（user + org + trial + 连接占位一次创建），只把注册后的落点改为验证页 | 拆分会引入 pending 用户状态与清理任务，并破坏 org/trial 创建的原子性 |
| 密码长度 | ≥15 位 | **保留 12–128 位**，补弱密码黑名单 | 已有 MFA 与登录限流；OWASP 2024 基线为 12 位；改 15 会与现有测试、文案、存量用户冲突 |

**本轮（P0）只做五件事：试用防刷、条款留痕、Turnstile、认证邮件隔离、注册后落点修复。**

---

## 1. 当前代码的真实状态（已核实）

### 1.1 已经实现，不需要重做

| 能力 | 位置 |
| --- | --- |
| 邮箱 + 密码注册（邮箱、密码、确认密码、品牌名、开票规模、开票平台） | `src/app/signup/page.tsx` |
| 注册事务：users + orgs + plans_billing + stripe_connections 一次创建 | `signUpAction` |
| 14 天试用；同邮箱二次注册直接只读 | `newTrialRow()` / `trialLedger` |
| 11 条默认催收规则 | `ensureDefaultRules()` |
| 注册即自动登录（短期 preauth token） | `createPreauthToken` |
| 邮箱验证：一次性 token、24 小时、GET 渲染确认页、POST 才消费 | `/verify-email` + `verifyEmailAction` |
| 未验证邮箱时拦截所有写操作 | `requireVerifiedUser()` |
| 密码哈希 scrypt（异步） | `src/lib/security/credentials.ts` |
| 数据库会话 + sessionVersion 撤销 | `user_sessions` / `session-store.ts` |
| TOTP + 恢复码 + 15 分钟 step-up | `src/lib/security/mfa.ts`、`step-up.ts` |
| 登录 / 注册 / 重置 / 验证 / 审计 / Checkout 限流（数据库级、多实例安全） | `rate_limit_buckets` |
| 密码重置：1 小时 token、一次性、撤销全部会话 | `password-reset.ts` |
| 账号删除：密码 + MFA step-up + `DELETE` 确认 | `deleteAccountAction` |
| 账号导出（剔除密钥） | `/api/account/export` |
| CSP / HSTS / 同源校验 / 请求体上限 | `middleware.ts`、`next.config.ts` |
| Demo 登录仅限非生产 mock | `isDemoLoginAllowed()` |

### 1.2 真实的缺口

| # | 缺口 | 影响 | 优先级 |
| --- | --- | --- | --- |
| 1 | `normalizeEmail()` 只做 NFKC + 小写，未折叠 `+tag` 与 Gmail 点号 | 同一 Gmail 可无限领试用，直接漏收入 | P0 |
| 2 | 注册页无条款/隐私勾选，无 `user_consents` 表 | 收费合规硬伤 | P0 |
| 3 | 无机器人校验 | 分布式注册可烧光邮件额度 | P0 |
| 4 | 认证邮件与催收邮件共用 `RESEND_API_KEY` / `RESEND_FROM` | 催收投诉会拖累验证邮件送达 | P0 |
| 5 | 无认证邮件日预算 | 额度被恶意耗尽后真实用户收不到验证邮件 | P0 |
| 6 | 注册后直接进 Dashboard，一操作就被弹去验证 | 首屏体验断层 | P0（一行跳转） |
| 7 | 无 Google 登录 | 少一个主流入口 | P1 |
| 8 | 无邮箱变更流程 | 用户无法更换登录邮箱 | P1 |
| 9 | 无一次性邮箱/MX 检查 | 试用滥用 | P1 |
| 10 | 无 Passkey | 长期安全升级项 | P2 |
| 11 | 无新设备通知 | 账号接管发现慢 | P2 |

---

## 2. 登录方式矩阵

| 方式 | 阶段 | 状态 | 说明 |
| --- | --- | --- | --- |
| 邮箱 + 密码 | 已有 | ✅ | 12–128 位；本轮补弱密码黑名单 |
| 邮箱验证链接 | 已有 | ✅ | GET 只渲染确认页，POST 才消费 |
| Demo 一键登录 | 已有 | ✅ | 仅非 production 的 mock 模式 |
| TOTP + 恢复码 | 已有 | ✅ | 敏感操作需 15 分钟内 step-up |
| Google 登录 | P1 | ⬜ | Auth.js Google Provider，仅接受 `email_verified === true` |
| Microsoft 登录 | P2 | ⬜ | 普通 Entra 多租户应用；邮箱声明视为未验证 |
| Passkey | P2 | ⬜ | SimpleWebAuthn 自建，不用 Auth.js 实验性 provider |
| 邮箱验证码登录 | 不做 | — | 与现有密码路径重复；报告建议的"低保证会话"会增加一套权限等级 |
| 手机号 / SMS | 不做 | — | NIST 列为受限认证方式；且无付费意愿 |
| SAML / SSO | 不做 | — | 无已验证企业需求 |
| Apple 登录 | 不做 | — | 无证据表明 Web B2B 必需 |

---

## 3. 注册流程（最终版）

```text
/pricing 或首页
  → /signup（可携带 plan / cycle 意图）
  → 填写：邮箱、密码、确认密码、品牌名、开票规模、开票平台
  → 勾选「同意服务条款与隐私政策」（新增，必填）
  → 通过 Turnstile（新增，服务端校验，fail-closed）
  → 服务端校验 + 限流 + 邮箱唯一性 + 试用资格（按 abuse_key 判定）
  → 单个事务创建：users + orgs + plans_billing + stripe_connections
  → 写 trial_ledger（email_normalized + abuse_key）
  → 写 user_consents（条款版本 + 时间）
  → 生成 11 条默认规则
  → 发送验证邮件（认证子域 + 认证 Key）
  → 自动登录
  → 跳转 /verify-email?required=1 （修复：不再直接进 Dashboard）
```

### 3.1 服务端规则

| 环节 | 规则 |
| --- | --- |
| 邮箱规范化 | NFKC + trim + 小写（保持现状，作为登录身份） |
| 试用判定 | 单独用 `abuse_key`：去掉 `+tag`，`gmail.com`/`googlemail.com` 再去掉本地部分点号；命中则不发新试用，账号仍可创建（只读） |
| 密码 | 12–128 位；新增常见弱密码黑名单；允许粘贴与密码管理器；不做复杂度强制 |
| Turnstile | 注册、重发验证、重置密码三处强制；token 单次、300 秒有效；服务不可用时拒绝（fail-closed） |
| 限流 | 沿用现有：注册 3 次/小时/IP、20 次/小时/全站；新增 3 次/天/邮箱 |
| 邮件预算 | 认证邮件全局日预算，默认取 Resend 配额的 50%；超额返回"稍后重试"，不创建用户 |
| 失败行为 | Turnstile 服务异常 → 拒绝；邮件发送失败 → 记录日志但不回滚账号（用户可在验证页重发） |

### 3.2 为什么保留"先建号、后验证"

现有事务保证 user/org/trial/连接占位同时存在，任何一步失败都不会留下半成品。改为"先验证再建号"会引入 pending 状态、过期清理、以及"验证后建号失败"的新失败分支。当前设计已通过 `requireVerifiedUser` 把未验证账号限制在只读，安全性等价。

---

## 4. 登录流程（最终版）

### 4.1 邮箱密码登录

```text
/login
  → 输入邮箱 + 密码
  → 限流：20/15min/IP、10/15min/邮箱、5/15min/(IP+邮箱)
  → 密码错误统一文案，不暴露邮箱是否存在
  → 若启用 MFA：进入 /login/mfa 挑战页（TOTP 或恢复码）
  → 登录成功：轮换会话 ID、写 user_sessions、sessionVersion 校验
  → 跳转 /dashboard
```

要点：

- 密码错误时对不存在的邮箱也执行一次等量哈希，避免时间侧信道。
- 登录失败次数不锁定账号，只做限流。
- 会话 Cookie：`HttpOnly; Secure; SameSite=Lax`（现有）。

### 4.2 MFA 与 step-up

| 场景 | 要求 |
| --- | --- |
| 日常操作（看板、审批、发送） | 登录即可 |
| 导出数据、删除账号、修改密码、连接/断开 Stripe、Checkout | 15 分钟内 step-up（现有） |
| 连接 `rk_live_` 受限密钥 | **强提示启用 MFA**；允许本次连接；7 天后再次连接或轮换密钥时未启用 MFA 则拦截 |
| 连接 `rk_test_` 密钥 | 不要求 MFA |

"7 天宽限"通过 `orgs.live_key_first_connected_at` 记录首次 live 连接时间，在第 7 天后由连接动作校验 MFA 是否启用。

### 4.3 Demo 登录

仅 `NODE_ENV !== "production"` 且 `STRIPE_MODE !== "live"` 时显示与服务端放行；生产环境即使误配 mock 也拒绝。

---

## 5. 账号关联与恢复

### 5.1 Google 登录（P1）

- 唯一标识用 `provider + subject`，不用邮箱。
- 只接受 `email_verified === true`。
- 关联规则：

| 场景 | 处理 |
| --- | --- |
| 新 Google 邮箱 | 创建账号，邮箱标记已验证，写 `auth_identities` |
| 同邮箱已有激活账号 | **不自动关联**，提示"请先用原方式登录后在设置中关联" |
| 同邮箱为未验证账号 | 视为待确认，仍要求先用原方式登录后再关联（不替换，避免误删数据） |
| `email_verified !== true` | 拒绝 |
| 已登录用户主动关联 Google | 需要 10 分钟内 step-up |
| 解除关联 | 必须保留至少一种可用登录方式 |

- 绝不开启 `allowDangerousEmailAccountLinking`。

### 5.2 忘记密码

保持现状：邮箱重置链接（1 小时、一次性）→ 设置新密码 → 撤销全部会话 → 不自动登录。已启用 MFA 的账号重置后仍需 TOTP/恢复码。

### 5.3 邮箱变更（P1）

```text
设置 → 修改邮箱
  → 当前密码 或 step-up
  → 向新邮箱发送验证链接
  → 向旧邮箱发送"若这不是你操作"的撤销链接（72 小时）
  → 新邮箱确认后更新 users.email
  → 旧邮箱收到完成通知
```

---

## 6. 机器人与滥用防御

### 6.1 分层

| 层 | 手段 | 阶段 |
| --- | --- | --- |
| 边缘 | Cloudflare Turnstile（注册、重发、重置强制；登录风险触发） | P0 |
| 应用 | 现有 DB 限流（IP / 邮箱 / IP+邮箱 / 全局） | 已有 |
| 邮箱 | 一次性邮箱域名拦截 + MX 检查（DNS 失败时放行并标记） | P1 |
| 身份 | `abuse_key` 折叠别名，仅用于试用判定 | P0 |
| 业务 | 一个 Stripe 账户 ID 只能领一次试用（`trial_ledger.stripe_account_id` 已有唯一约束） | 已有 |

### 6.2 Turnstile 服务端校验

- 环境变量：`TURNSTILE_SITE_KEY`、`TURNSTILE_SECRET`。
- 校验失败、超时、token 重放一律拒绝。
- 生产环境缺少变量时启动失败（纳入 `productionEnvIssues`）。

### 6.3 认证邮件预算

- 复用 `rate_limit_buckets`，键为 `auth-mail:global:<YYYY-MM-DD>`。
- 上限取 `AUTH_MAIL_DAILY_BUDGET`（生产必须显式配置）。
- 超额时注册/重发返回"服务繁忙，请稍后重试"，不创建用户、不扣额度。

---

## 7. 发信身份

| 用途 | 变量 | 说明 |
| --- | --- | --- |
| 认证邮件 | `AUTH_FROM`、`AUTH_RESEND_API_KEY` | 独立子域（如 `auth.example.com`）与独立 Key；未配置时回退到 `RESEND_FROM` / `RESEND_API_KEY`（仅限本地） |
| 客户催收邮件 | `RESEND_FROM`、`RESEND_API_KEY` | 保持现状 |
| 接收支持/隐私/DMARC | Cloudflare Email Routing | `support@`、`privacy@`、`security@`、`dmarc@` 转发到个人邮箱 |

生产校验：

- `AUTH_FROM` 与 `RESEND_FROM` **不能相同**（警告级，不阻断，避免因域名准备不足无法上线）。
- 认证邮件禁用打开/点击追踪。

---

## 8. 数据模型增量（迁移 0010）

```sql
-- 试用防刷：仅用于试用判定，不改变登录身份
ALTER TABLE trial_ledger ADD COLUMN abuse_key text;
CREATE INDEX trial_ledger_abuse_key_idx ON trial_ledger (abuse_key);
UPDATE trial_ledger
   SET abuse_key = lower(regexp_replace(email_normalized, '\+[^@]*@', '@'))
 WHERE abuse_key IS NULL;

-- 条款留痕
CREATE TABLE user_consents (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  document text NOT NULL,
  version text NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, document, version)
);

-- Google 登录绑定（P1）
CREATE TABLE auth_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('google','microsoft')),
  subject text NOT NULL,
  email text,
  email_verified boolean NOT NULL,
  linked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, subject)
);

-- live key MFA 宽限期
ALTER TABLE orgs ADD COLUMN live_key_first_connected_at timestamptz;
```

Passkey 表（`passkey_credentials`）留到 P2，不在本次迁移中。

---

## 9. 分期实施

### P0 · 本轮

1. 试用防刷：`abuse_key` + 注册时按 abuse_key 判定。
2. 条款留痕：`user_consents` + 注册页勾选。
3. Turnstile：注册、重发、重置三处强制。
4. 认证邮件隔离：`AUTH_FROM` / `AUTH_RESEND_API_KEY` + 全局日预算。
5. 注册后落点：`/verify-email?required=1`。
6. 弱密码黑名单。

验收：别名邮箱只能领一次试用；未勾选无法注册；无 Turnstile token 无法提交；认证邮件与催收邮件发信身份不同；注册后直接进入验证页。

### P1 · 下一轮

1. Google 登录 + `auth_identities` + 关联规则。
2. 邮箱变更流程。
3. 一次性邮箱 + MX 检查。
4. live key 的 MFA 强提示与 7 天宽限拦截。
5. 登录风险触发 Turnstile。

### P2 · 远期

1. Microsoft 登录。
2. Passkey（SimpleWebAuthn）。
3. 新设备登录通知。
4. DMARC 收紧到 `quarantine`。
5. SSO / SAML（仅在有真实企业需求时）。

---

## 10. 测试清单（按本方案调整）

| ID | 场景 | 期望 |
| --- | --- | --- |
| A-01 | 无 / 无效 Turnstile 注册 | 拒绝，不创建用户、不发邮件 |
| A-02 | Turnstile token 重放 | 第二次拒绝 |
| A-03 | Turnstile 服务超时 | fail-closed |
| A-04 | 已注册与未注册邮箱提交 | 响应与文案一致 |
| A-05 | 验证链接 GET / HEAD | 不改变状态 |
| A-06 | 验证链接 POST 两次 | 第二次失败 |
| A-07 | 25 小时后使用验证链接 | 失败 |
| A-08 | 重发验证 60 秒内 / 每小时第 6 次 | 限流 |
| A-09 | 认证邮件日预算耗尽 | 注册返回稍后重试，不创建用户 |
| A-10 | 未勾选条款 | 无法提交 |
| A-11 | `a+1@gmail.com` 与 `a+2@gmail.com` 先后注册 | 两个账号可建，第二个不发放试用 |
| A-12 | `a.b@gmail.com` 与 `ab@gmail.com` | 同上（试用只发一次） |
| A-13 | 一次性邮箱域名 | P1 后拒绝并提示 |
| A-14 | Google `email_verified=false` | P1 后拒绝 |
| A-15 | Google 同邮箱已有激活账号 | P1 后不自动关联 |
| A-16 | 未启用 MFA 连接 `rk_live_` | 允许首次连接 + 强提示 |
| A-17 | 7 天后仍未启用 MFA 再连接 | 拦截 |
| A-18 | 未启用 MFA 连接 `rk_test_` | 允许 |
| A-19 | 邮箱变更 | P1 后需双邮箱确认 |
| A-20 | 密码重置后 MFA 账号登录 | 仍需 TOTP/恢复码 |
| A-21 | 账号导出 / 删除 | 需 step-up |
| A-22 | Demo 登录在 production | 拒绝 |

---

## 11. 假设与未决

1. Resend 认证子域需你完成域名与 DNS 配置；代码只负责读取 `AUTH_FROM` / `AUTH_RESEND_API_KEY`。
2. Google OAuth 的品牌验证材料以 Google 当时的实际要求为准。
3. Turnstile 在 Cloudflare 控制台创建 widget 后才能拿到 site key / secret。
4. `abuse_key` 的 Gmail 点号折叠只对新记录生效；历史记录仅回填 `+tag` 折叠。
5. 密码长度保持 12 位，不做 15 位迁移。
6. 不引入独立的"会话保证等级"字段：以"是否启用 MFA + 15 分钟内 step-up"表达同一语义。
