# Oweline「邮件与发件身份」功能完整说明

## 1. 文档目的

本文档完整说明 Oweline 用户面板中：

`设置 → 邮件与发件身份`

菜单下的全部功能、页面内容、用户操作步骤、数据验证规则、发送身份解析逻辑、套餐权益、安全边界和当前实施状态。

本文档同时回答以下问题：

1. `From` 发件人和 `Reply-To` 回复邮箱分别是什么。
2. 用户如何接入自己的自定义发件邮箱。
3. 用户需要准备哪些信息、DNS 权限和邮箱控制权。
4. 用户是否需要填写 Resend API Key、邮箱密码、IMAP/SMTP 密码或应用专用密码。
5. 系统如何保证自定义域名、回复邮箱和多 Stripe 账户之间的身份一致。
6. 发送失败、域名失效、套餐降级或身份变更时，系统如何阻止错误发送。

> **P2 当前状态补充（2026-11-02）**
>
> 邮件发件身份现在不只包含“平台 From + 自定义域名”。Growth/Scale/Trial 还可以按上线状态使用 Gmail send-only 或 Microsoft Graph 主邮箱；Growth 和 Scale 还可在邀请制试点中使用固定供应商 SMTP。自定义域名仍然只需要 DNS；Gmail/Microsoft 使用 OAuth，不读取收件箱；SMTP 试点需要服务商生成的授权码或应用专用密码，不使用网页登录密码。SMTP、Microsoft 和 Gmail 入口只有在部署配置、供应商政策和组织套餐/邀请同时满足时才会显示。BYO-ESP 是 Scale 合同客户能力，默认不向普通用户显示。

---

## 2. 功能定位

「邮件与发件身份」用于集中管理客户在催收邮件中看到、以及回复时使用的邮件身份。

它管理两类完全不同的邮件地址：

### 2.1 From 发件地址

`From` 是客户邮箱客户端中显示的“发件人”。

示例：

```text
Acme Billing <billing@mail.acme.com>
```

其中：

- `Acme Billing` 是发件显示名。
- `billing@mail.acme.com` 是实际 From 发件地址。
- 该地址所属域名必须已经在 Resend 中验证。

### 2.2 Reply-To 回复地址

`Reply-To` 不负责发送邮件，而是告诉客户的邮箱客户端：

> 客户点击“回复”时，邮件应该发送到哪个邮箱。

示例：

```text
Reply-To: accounts-receivable@acme.com
```

客户点击回复后，邮件会进入该邮箱，而不是进入 Oweline 的邮箱。

### 2.3 两者的关系

Oweline 发出的邮件可以表现为：

```text
From: Acme Billing <billing@mail.acme.com>
Reply-To: accounts-receivable@acme.com
```

From 决定“谁发出这封邮件”，Reply-To 决定“客户回复到哪里”。

---

## 3. 套餐权益

自定义发件身份不是所有套餐均可使用。

| 能力 | Starter | Growth | Scale | Trial | Read-only |
|---|---:|---:|---:|---:|---:|
| 平台统一 From 发件地址 | 包含 | 包含 | 包含 | 包含 | 只读查看 |
| 自定义发件域名数量 | 0 | 1 | 3 | 1 | 0 |
| 已验证 Reply-To 邮箱数量 | 1 | 3 | 10 | 3 | 只读查看 |
| 按 Stripe 账户覆盖身份 | 不含 | 包含 | 包含 | 包含 | 只读查看 |

### 3.1 Starter

Starter 用户：

- 只能使用 Oweline 平台配置的统一发件地址。
- From 的邮箱域名归 Oweline 平台所有。
- 显示名可以使用商户品牌名，例如 `Acme via Oweline`。
- Reply-To 只能使用当前账号已验证的登录邮箱。
- 不能添加其他 Reply-To 地址。
- 不能添加自定义发件域名。
- 可以在页面中看到 Growth 升级入口。

### 3.2 Growth

Growth 用户：

- 可添加 1 个自定义发件域名。
- 可保存 3 个已验证 Reply-To 邮箱。
- 可在平台发件身份和自定义发件域名之间切换。
- 可为不同 Stripe 账户设置独立的 From 和 Reply-To 覆盖。

### 3.3 Scale

Scale 用户：

- 可添加 3 个自定义发件域名。
- 可保存 10 个已验证 Reply-To 邮箱。
- 可继续使用按 Stripe 账户覆盖的能力。

### 3.4 Trial

有效试用期完整继承 Growth 权益：

- 1 个自定义发件域名。
- 3 个已验证 Reply-To 邮箱。
- 组织级和 Stripe 连接级身份覆盖。

### 3.5 Read-only

只读状态：

- 可以查看历史配置。
- 不能新增、验证、修改或删除发件域名。
- 不能新增或修改 Reply-To。
- 不能修改默认身份。

---

## 4. 页面结构

进入：

`设置 → 邮件与发件身份`

页面按以下顺序展示。

### 4.1 页面标题与说明

页面标题：

```text
邮件与发件身份
```

页面说明：

> 管理客户收到的 From、回复邮箱、自定义域名与每个 Stripe 账户的发件覆盖。

### 4.2 Settings 页签

设置页顶部包含：

1. 常规
2. 邮件与发件身份
3. 连接
4. 自动化

在移动端，页签支持横向滚动，不会挤压或截断文字。

### 4.3 操作结果提示

页面会针对以下操作显示成功或警告提示：

- 默认发件身份已更新。
- 回复邮箱已验证。
- 测试邮件已被邮件服务商接受，并已写入发件箱。
- 域名添加、验证、检查或删除结果。
- 输入内容、套餐限制、域名冲突或验证码错误。

“服务商接受”只表示邮件已经进入邮件服务商处理，不等同于最终送达。最终送达、退信和投诉状态以投递 Webhook 回写为准。

---

## 5. 发件就绪状态

页面第一张卡片为“发件就绪状态”。

它展示四项状态：

1. 邮件服务
   - Ready：邮件服务配置可用。
   - Action required：服务端配置不完整。

2. 发件身份
   - 显示当前解析出的 From 地址。
   - 配置无效时显示具体错误原因。

3. 回复邮箱
   - 显示当前发送使用的 Reply-To。
   - 未配置时显示 Action required。

4. 套餐资格
   - Growth / Scale / Trial。
   - Starter 显示 `平台专用`。

该卡片用于让用户快速判断：

- 现在是否可以发送。
- 当前使用哪个 From。
- 客户回复会进入哪个邮箱。
- 套餐是否允许自定义身份。

---

## 6. 默认发件身份

默认发件身份用于：

- 没有单独配置 Stripe 覆盖的账户。
- 组织级默认邮件发送。

### 6.1 邮件头预览

页面显示最终邮件头预览：

```text
From: 发件显示名 <实际 From 邮箱>
Reply-To: 当前默认回复邮箱
```

如果身份尚未通过验证，会显示：

```text
Not ready
```

### 6.2 Starter 用户

Starter 用户看到：

- 平台统一 From。
- 品牌显示名。
- 登录邮箱作为 Reply-To。
- 升级按钮。

Starter 不显示可编辑的自定义域名选择。

### 6.3 Growth、Scale、Trial 用户

可以在两种模式之间显式切换：

1. 使用平台发件身份
2. 使用默认自定义域名

切换到默认自定义域名前，必须至少有一个已验证且被设为默认的域名。

系统不会因为用户添加了域名就自动切换 From。用户必须明确选择发件模式。

### 6.4 身份变更影响

修改默认 From 或 Reply-To 后：

- 已有自动发送授权会暂停。
- 旧审批哈希会失效。
- 待审批事件需要重新确认。
- 系统不会使用旧授权继续发送新身份邮件。

---

## 7. 自定义发件域名

### 7.1 功能作用

自定义发件域名允许客户看到商户自己的发件地址，例如：

```text
Acme Billing <billing@mail.acme.com>
```

而不是：

```text
Acme via Oweline <platform-address@oweline-domain>
```

### 7.2 用户需要准备的权限

用户必须拥有或有权管理目标域名的 DNS。

具体包括：

1. 有权登录域名注册商或 DNS 服务商。
2. 有权为目标域名或子域名添加以下记录：
   - MX
   - TXT
   - CNAME（如果 Resend 返回）
   - CAA（如果 Resend 返回）
3. 能查看 DNS 记录是否生效。
4. 能维护已有的 DMARC 策略。

用户不需要：

- 把域名注册商账号交给 Oweline。
- 把 DNS 登录密码交给 Oweline。
- 填写 Resend API Key。
- 填写邮箱密码。
- 填写 IMAP/SMTP 密码。
- 填写应用专用密码。

### 7.3 用户需要填写的信息

添加自定义域名时，用户只需要填写：

```text
域名或子域名
```

推荐使用专用子域名，例如：

```text
mail.example.com
```

或：

```text
billing.example.com
```

不要直接输入：

- `https://...`
- 邮箱地址
- IP 地址
- localhost
- 包含路径或端口的字符串

### 7.4 域名创建流程

1. 用户填写域名。
2. 系统进行域名格式校验。
3. 系统检查套餐域名数量上限。
4. 系统检查该域名是否已被其他组织占用。
5. 系统在 Oweline 的 Resend 团队中创建域名。
6. Resend 返回 DNS 记录和初始状态。
7. Oweline 保存域名、Resend Domain ID、DNS 记录和状态。
8. 页面展示需要用户配置的 DNS 记录。

### 7.5 DNS 记录展示

每条记录展示：

1. 记录类型：
   - MX
   - TXT
   - CNAME
   - CAA
2. 主机名。
3. 记录值。
4. TTL。
5. MX 优先级（如返回）。
6. 当前状态。
7. 复制按钮。

页面明确提示：

> DNS 记录是公开配置，不是密码，可安全复制。

### 7.6 SPF、DKIM 与 DMARC

#### SPF

Resend 返回的 SPF MX 和 TXT 记录用于：

- 指定发信返回路径。
- 支持 SPF 验证。
- 支持退信处理。
- 改善 DMARC 对齐。

#### DKIM

DKIM 记录用于：

- 对邮件进行密码学签名。
- 让接收方验证邮件未被篡改。
- 建立域名发信信誉。

#### DMARC

Oweline 不盲目提供一个固定 DMARC 记录覆盖用户现有策略。

页面提示用户：

> DMARC 应沿用现有策略，不要为了接入 Oweline 盲目覆盖已有 `_dmarc` 记录。

如果用户尚未配置 DMARC，应由其根据现有邮件体系和域名策略制定。

### 7.7 域名验证

用户配置 DNS 后，可以点击：

- 重新验证
- 检查状态

“重新验证”会调用 Resend 验证接口。

“检查状态”只重新读取域名当前状态，不主动触发验证。

### 7.8 域名状态

系统支持以下状态：

| 状态 | 含义 |
|---|---|
| `not_started` | DNS 尚未开始配置 |
| `pending` | 正在等待 DNS 生效或验证 |
| `partially_verified` | 部分记录已验证 |
| `verified` | 域名验证完成，可用于发送 |
| `failed` | 验证失败 |
| `partially_failed` | 部分记录失败 |
| `disabled` | 当前不可用 |

只有 `verified` 状态可用于自定义 From。

### 7.9 From 地址设置

域名验证通过后，用户可以设置：

1. From 显示名。
2. From local-part。

示例：

```text
显示名：Acme Accounts Receivable
local-part：ar
域名：mail.acme.com
```

最终 From：

```text
Acme Accounts Receivable <ar@mail.acme.com>
```

允许的 local-part 示例：

- `billing`
- `accounts`
- `ar`
- `collections`
- `accounts-receivable`
- `ar.team`

异常字符、换行、header injection、空值和过长值会被拒绝。

域名验证通过后，不需要为每个 local-part 单独验证邮箱，因为域名所有权已经通过 SPF/DKIM 证明。

### 7.10 默认域名

一个组织只能有一个默认发件域名。

设置默认域名时，系统会：

1. 清除该组织其他域名的默认标记。
2. 将目标域名设为默认。
3. 保存显示名和 local-part。
4. 将组织发件模式切换为 `custom_domain`。
5. 暂停已有自动发送授权。

### 7.11 删除域名

不能删除以下域名：

- 当前默认域名。
- 被 Stripe 账户发件覆盖引用的域名。

必须先将另一个域名设为默认，或先删除对应 Stripe 覆盖。

---

## 8. Reply-To 回复邮箱

### 8.1 功能作用

Reply-To 是客户点击“回复”后实际进入的邮箱。

它不是实际发件人。

### 8.2 Starter

Starter 只能使用：

```text
当前用户已验证的登录邮箱
```

Starter 不能添加其他 Reply-To。

### 8.3 Growth、Scale、Trial

用户可以添加多个 Reply-To：

- Growth：最多 3 个。
- Scale：最多 10 个。
- Trial：最多 3 个。

同一时间只有一个默认 Reply-To。

### 8.4 添加流程

1. 输入目标回复邮箱。
2. 系统检查邮箱格式。
3. 系统检查套餐数量上限。
4. 系统检查是否已经验证。
5. 系统检查 60 秒重发冷却。
6. 系统执行邮箱和 IP 限流。
7. 系统检查认证邮件全局预算。
8. 系统生成 6 位数字验证码。
9. 系统只保存验证码 HMAC，不保存明文。
10. 系统向目标邮箱发送验证码。
11. 用户在设置页输入验证码。
12. 验证成功后，该地址标记为 `verified`。
13. 如果组织中尚无默认 Reply-To，该地址自动成为默认。

### 8.5 验证码规则

- 6 位十进制数字。
- 10 分钟有效。
- 最多允许 5 次错误尝试。
- 60 秒内不能重复请求。
- 同一邮箱每小时最多 5 次。
- 同一 IP 每小时最多 10 次。
- 受认证邮件全局日预算限制。
- 验证码使用 HMAC 摘要保存。
- 使用恒定时间比较。

### 8.6 默认 Reply-To

用户可以将任意已验证 Reply-To 设为默认。

设置默认后会：

1. 清除其他地址的默认标记。
2. 将目标地址设为默认。
3. 同步兼容字段到组织记录。
4. 暂停已有自动发送授权。

### 8.7 删除 Reply-To

不能删除当前默认 Reply-To。

必须先选择其他已验证地址作为默认值。

被 Stripe 账户覆盖引用的回复邮箱也不能直接删除。

---

## 9. 按 Stripe 账户覆盖

### 9.1 使用场景

一个 Oweline 工作区可能连接多个 Stripe 账户，每个账户可能代表不同品牌。

系统支持为每个 Stripe 账户单独设置发件身份。

### 9.2 继承规则

#### 继承组织

Stripe 账户使用组织默认发件身份。

#### 平台身份

该 Stripe 账户强制使用 Oweline 平台发件地址。

#### 自定义域名

该 Stripe 账户使用指定的已验证自定义域名。

### 9.3 可覆盖内容

每个 Stripe 账户可以设置：

1. 发件模式：
   - 继承组织
   - 平台身份
   - 自定义域名
2. 发件域名。
3. Reply-To。
4. From 显示名。
5. From local-part。

### 9.4 身份优先级

最终发送身份按以下优先级解析：

1. Stripe 连接覆盖。
2. 组织默认自定义域名。
3. Oweline 平台发件身份。

### 9.5 安全要求

- Stripe connection 必须属于当前组织。
- 发件域名必须属于当前组织。
- Reply-To 必须属于当前组织且已经验证。
- 不能通过提交其他组织的 ID 使用他人身份。
- 修改覆盖会暂停自动发送授权。

---

## 10. 测试投递

页面提供“发送测试邮件”按钮。

### 10.1 收件人限制

测试邮件只能发送到：

```text
当前登录用户的已验证邮箱
```

不能填写任意客户地址。

### 10.2 测试邮件行为

测试邮件使用真实发送链路：

1. 解析当前默认 From。
2. 解析当前默认 Reply-To。
3. 使用平台邮件服务配置。
4. 写入 Outbox。
5. 返回邮件服务商消息 ID。

### 10.3 状态含义

- Provider accepted：服务商已接受。
- Delivered：投递 Webhook 确认最终送达。
- Bounced：退信。
- Complained：投诉。

页面不会把 Provider accepted 描述成最终送达。

---

## 11. 发送身份解析与发送链路

### 11.1 统一解析

所有客户邮件必须经过同一个发送身份解析逻辑。

包括：

- 手动审批邮件。
- 自动发送邮件。
- 审批后立即发送。
- 测试邮件。

### 11.2 身份解析结果

最终身份包含：

```text
source
fromEmail
fromName
replyToEmail
domainId
connectionId
versionHash
```

### 11.3 身份不可用

以下情况会阻止发送：

- 自定义身份不再符合套餐权益。
- 域名未验证。
- 域名状态变为失败。
- 默认 Reply-To 被删除。
- Reply-To 未验证。
- Stripe 覆盖引用无效。
- From local-part 非法。
- 邮件头注入尝试。

系统不会静默回退到另一个 From。

事件会进入暂停状态，并要求用户修复配置或明确切换身份。

### 11.4 Outbox 审计

Outbox 记录：

- 实际 From。
- From 显示名。
- Reply-To。
- 身份来源。
- 发件域名 ID。
- Stripe connection ID。
- 收件人。
- 主题。
- Provider message ID。
- 发送状态。

### 11.5 投递状态

Resend Webhook 继续处理：

- delivered
- bounced
- complained
- delivery_delayed
- failed

投诉会暂停组织发送；退信地址会进入抑制名单。

---

## 12. 用户实际操作流程

### 12.1 Starter 用户

1. 验证登录邮箱。
2. 进入“邮件与发件身份”。
3. 填写品牌名。
4. 使用平台发件身份。
5. 确认 Reply-To 为登录邮箱。
6. 配置 Stripe 和催收规则。
7. 使用审批队列发送。

Starter 不需要填写任何邮件服务密钥。

### 12.2 Growth 用户

1. 进入“邮件与发件身份”。
2. 在“自定义发件域名”中输入域名。
3. 到 DNS 服务商添加 Resend 返回的 MX、TXT、CNAME、CAA 记录。
4. 回到 Oweline 点击“重新验证”。
5. 状态变为 `verified`。
6. 设置 From 显示名和 local-part。
7. 点击“设为默认”。
8. 在“回复邮箱”中发送验证码。
9. 输入 6 位验证码完成验证。
10. 选择默认 Reply-To。
11. 如有多个 Stripe 账户，分别设置覆盖。
12. 点击“发送测试邮件”。
13. 到 Outbox 检查 From 和 Reply-To。
14. 完成自动发送授权后启用自动发送。

### 12.3 Scale 用户

流程与 Growth 相同，但最多可以添加 3 个域名和 10 个回复邮箱。

---

## 13. 当前服务端配置

普通用户不需要管理以下变量。

这些变量仅由 Oweline 运营方配置在服务器环境中：

```text
RESEND_MODE=live
RESEND_API_KEY=...
RESEND_FROM=...
RESEND_DOMAIN_API_KEY=...
RESEND_DOMAIN_REGION=us-east-1
```

### 13.1 RESEND_MODE

控制客户/系统邮件是否真实投递。

- `mock`：只写入本地 Outbox。
- `live`：真实调用 Resend。

### 13.2 RESEND_API_KEY

用于发送客户邮件。

不得暴露给浏览器或普通用户。

### 13.3 RESEND_FROM

平台统一发件地址。

Starter 的发件邮箱来自该变量。

### 13.4 RESEND_DOMAIN_API_KEY

只用于服务端调用 Resend 域名管理接口：

- create
- get
- verify
- remove

不得暴露给普通用户。

### 13.5 RESEND_DOMAIN_REGION

域名发送区域。

默认：

```text
us-east-1
```

---

## 14. 当前本地开发状态

当前项目在本地开发模式下：

- 域名管理使用 mock Provider。
- 可以完整测试添加、验证、删除域名。
- 不会调用真实 Resend 域名 API。
- 客户邮件是否真实发送取决于 `RESEND_MODE`。
- 认证邮件和客户催收邮件使用不同配置。

管理员或开发人员可以看到域名 Provider 是否就绪。

普通用户不会看到 API Key 或密钥输入框。

---

## 15. 安全与隔离

### 15.1 租户隔离

所有域名、Reply-To 和 Stripe 覆盖查询都必须带 `org_id`。

跨组织提交域名 ID、Reply-To ID 或 connection ID 会被拒绝。

### 15.2 唯一约束

- 同一域名不能绑定到两个组织。
- 同一组织内邮箱规范化后不能重复。
- 同一组织只能有一个默认域名。
- 同一组织只能有一个默认 Reply-To。

### 15.3 权限

所有发件身份操作都要求：

- 已登录。
- 当前组织有效。
- 具备管理规则/发件身份的套餐能力。

添加域名、设置默认身份、删除配置等敏感操作还要求近期 step-up。

### 15.4 验证码安全

- 不保存明文验证码。
- HMAC 中包含组织、邮箱和验证码。
- 限制有效期和错误次数。
- 验证码成功或重发后旧挑战失效。

### 15.5 Header Injection

所有 From 显示名和地址都经过清理：

- 移除 CR/LF。
- 移除控制字符。
- 移除尖括号和双引号。
- 限制长度。
- local-part 使用严格字符集。

---

## 16. 常见错误

### 16.1 域名格式错误

原因：

- 填写了 URL。
- 填写了邮箱。
- 填写了 IP。
- 使用了不合法字符。

处理：

- 只填写域名本身，例如 `mail.example.com`。

### 16.2 域名数量已达上限

原因：

- Starter 无权添加。
- Growth 已有 1 个。
- Scale 已有 3 个。

处理：

- 升级套餐。
- 删除不再使用的域名。

### 16.3 域名已被占用

原因：

- 域名已绑定当前或其他组织。

处理：

- 检查现有域名列表。
- 联系支持核对域名所有权。

### 16.4 域名未验证

原因：

- DNS 尚未生效。
- SPF/DKIM 记录错误。
- DNS 被代理或拦截。

处理：

- 对照 DNS 表重新检查。
- 等待 DNS 传播。
- 点击“重新验证”。

### 16.5 Reply-To 验证码错误

原因：

- 验证码错误。
- 已过期。
- 已达到尝试上限。

处理：

- 等待冷却后重新发送。
- 检查是否在正确邮箱中查看。

### 16.6 不能删除默认 Reply-To

原因：

- 必须先有其他已验证默认地址。

处理：

- 先添加并验证新邮箱。
- 设为默认。
- 再删除旧邮箱。

### 16.7 Stripe 覆盖身份无效

原因：

- 域名未验证。
- Reply-To 未验证。
- 引用了其他组织资源。
- 套餐降级。

处理：

- 修复域名或 Reply-To。
- 切换为平台身份。
- 升级套餐。

---

## 17. 产品边界

本功能不提供：

- 用户自带 Resend 账号。
- 用户自行填写 Resend API Key。
- 邮箱密码托管。
- IMAP 收件箱连接。
- SMTP 账号密码连接。
- 自定义域名收件。
- 自动覆盖用户 DMARC 记录。
- 无 DNS 控制权情况下的域名伪造。
- 静默更换 From 身份。

本功能提供：

- 域名级发件身份验证。
- 任意合法 local-part。
- 多 Reply-To 邮箱验证。
- 组织默认身份。
- Stripe 账户级覆盖。
- 身份失效暂停发送。
- Outbox 身份审计。
- 套餐级服务端限制。

---

## 18. 当前实现文件

主要实现位于：

```text
src/app/dashboard/settings/email/page.tsx
src/lib/email/identity-service.ts
src/lib/email/sending-identity.ts
src/lib/email/domain-provider.ts
src/lib/email/send.ts
drizzle/0014_custom_sending_identities.sql
```

权益定义位于：

```text
src/lib/plans/gating.ts
```

订阅展示位于：

```text
src/app/pricing/page.tsx
src/components/marketing/pricing-calculator.tsx
src/app/dashboard/billing/page.tsx
```

---

## 19. 结论

当前实现允许 Growth、Scale 和有效试用期用户在 Oweline 内完成：

- 自定义发件域名添加。
- DNS 记录配置。
- Resend 域名验证状态检查。
- 自定义 From 显示名和 local-part。
- 多 Reply-To 邮箱验证和默认选择。
- 按 Stripe 账户覆盖发件身份。
- 测试投递。
- Outbox 审计。
- 自动发送身份快照失效。

普通用户不需要提交任何邮件 API Key 或邮箱密码。

用户真正需要具备的是：

1. 目标域名的 DNS 管理权限。
2. 目标 Reply-To 邮箱的收件能力。
3. 对所选 Stripe 账户的管理权限。

生产环境还需要 Oweline 运营方配置平台级 Resend Key、已认证平台发件地址和域名管理 Key。只有这些服务端配置完成后，自定义域名验证和真实客户邮件投递才能在线上完整运行。
