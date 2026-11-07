import type { LegalDoc } from "./types";

export const PRIVACY: Record<"en" | "zh", LegalDoc> = {
  en: {
    title: "Privacy Policy",
    updated: "Last updated: 2026-11-07",
    intro:
      'This Privacy Policy explains how Oweline ("欧维灵"), a software product operated by YUANCHEN ZHU, an individual based in Harbin, Heilongjiang, China ("we", "us"), processes personal data when you use the Oweline web application and related services (the "Service"). It is an informational notice: it describes processing but does not by itself constitute consent, and it does not limit your statutory rights. Contact: support@oweline.com.',
    sections: [
      {
        title: "Who we are and scope",
        clauses: [
          "Oweline is operated by YUANCHEN ZHU, an individual based in Harbin, Heilongjiang, China. You can reach us at support@oweline.com for any privacy question or request.",
          "This policy covers the Service as a whole. Where the Service processes your customers' data at your direction, the Data Processing Agreement applies in addition and defines the respective roles.",
          "In case of conflict between language versions, the English version prevails.",
        ],
      },
      {
        title: "Data we process",
        clauses: [
          "Account data: your email address, password (stored only as a salted hash), encrypted multi-factor secret if enabled, sign-in method (password, email code, or Google), and records of which document versions you accepted or acknowledged, and when.",
          "Mailbox connection data: the provider, primary sending address, granted scopes, connection status, encrypted OAuth access and refresh tokens for Gmail or Microsoft, or an encrypted SMTP app password for an invite-only provider. Oweline uses these connections only to send messages and does not read mailbox contents.",
          "Organization data: workspace and brand names, billing or notification contacts you designate, and notification settings you configure (email recipients, Telegram chat configuration, Slack webhook URL).",
          "Stripe connection metadata: identifiers of connected Stripe accounts, connection labels and synchronization timestamps. Connection credentials are stored encrypted.",
          "Invoice and customer data imported from your Stripe account: invoice identifiers, amounts, currency, status, due dates, customer names, billing email addresses, payment failure reasons, and customer metadata fields synced from Stripe.",
          "Collection configuration and activity: rules you create (category, timing offsets, conditions, extra recipients), collection events, approvals, and the suppression list of addresses that opted out.",
          "Delivery data: transport, provider acceptance, delivery events where the provider supplies them, bounces, complaints, unsubscribe events and operator review records. Gmail, Microsoft Graph and SMTP may provide only acceptance and not final delivery.",
          "Security and audit data: security events such as sign-ins and sensitive-action verifications, with IP addresses stored only in hashed form.",
          "Trial and abuse-prevention data: trial start records and a normalized email key used to prevent duplicate trials.",
          "Authentication challenge data: email verification codes stored only as keyed hashes, their expiry and attempt counts, and short-lived signup tickets.",
          "Webhook configuration data: endpoint URLs you register, signing secrets stored encrypted, and delivery attempt records including status codes.",
          "Acceptance and authorization records: the versions of our documents you accepted or acknowledged, your connection confirmations for Stripe accounts, and your authorizations for automatic sending (including snapshots of the rules and settings you authorized), with timestamps, the method used and a hashed IP address.",
        ],
      },
      {
        title: "Purposes and legal bases",
        clauses: [
          "Providing the Service: importing your invoice data, generating and sending reminders, recording outcomes and producing reports. Basis: performance of our contract with you.",
          "Account security and abuse prevention: authentication, rate limiting, bot protection, duplicate-trial prevention and security logging. Basis: our legitimate interest in a secure service, and compliance with legal obligations where applicable.",
          "Billing: processing payments and keeping records of charges. Basis: performance of contract; record-keeping under legal obligation.",
          "Service communications: transactional emails about your account, security notices and, where you configure them, notifications through Telegram or Slack. Basis: performance of contract; your configuration.",
          "Product improvement: analyzing aggregated usage to improve reliability. Basis: our legitimate interest; personal data is aggregated or minimized for this purpose.",
          "Compliance with law: responding to lawful requests and retaining records where required. Basis: legal obligation.",
          "Where the Personal Information Protection Law of the People's Republic of China (PIPL) applies, the corresponding bases are: necessity for the performance of a contract to which you are party, and other statutory bases it recognizes.",
        ],
      },
      {
        title: "Controller and processor roles",
        clauses: [
          "For the customer data that you direct the Service to process in your collection workflows, you are the controller (or the person holding an equivalent role under the law applicable to you) and we act as the processor, processing only on your instructions as expressed in your Service configuration. The Data Processing Agreement sets out the details, including security measures, sub-processors and incident handling.",
          "For our own account, security, trial and product data, we are the controller and this policy applies directly to that processing.",
        ],
      },
      {
        title: "Service providers",
        clauses: [
          "Resend (email delivery): we use it to deliver transactional and collection emails. It receives the sender, recipient, subject and body of messages sent through the Service.",
          "Creem (payments, merchant of record): it processes subscription payments and related taxes and receives billing-related data needed for that purpose.",
          "Cloudflare Turnstile (bot protection): it verifies that form submissions come from humans and receives the data described by its own privacy notice.",
          "Telegram and Slack (notifications): these receive only the notification content you choose to route to them, after you configure an endpoint in Settings.",
          "Google (sign-in): when you use Google sign-in, your Google account identity (email address, name and verified status) is processed for authentication and account creation. That identity data is also governed by Google's privacy policy. Google is not a recipient of your Service data otherwise.",
          "Google and Microsoft (optional mailbox sending): if you connect a Gmail or Microsoft mailbox for sending, the relevant provider processes authentication data and the messages you send through that mailbox under its own terms and privacy policy. Oweline does not use these connections to read inbox contents.",
          "Your email provider (optional SMTP pilot): if you connect an invite-only SMTP mailbox, the provider you select processes your account credentials, authentication metadata and the messages sent through it. SMTP app passwords may also permit broader mailbox access; Oweline stores them encrypted and uses them only for sending.",
          "Hosting and infrastructure: Alibaba Cloud provides ECS compute in the United States (Virginia). Our production database (PostgreSQL) runs on that same ECS instance, and Alibaba Cloud OSS provides backup storage; Cloudflare provides DNS, CDN and WAF; GitHub hosts source code and CI. These providers process data in the United States and other locations where they operate.",
        ],
      },
      {
        title: "Authentication and sign-in data",
        clauses: [
          "Email verification codes are generated as six-digit numbers, stored only as keyed hashes, valid for 10 minutes and limited in attempts. Signup completion tickets are signed, short-lived and single-use.",
          "Password reset links are single-use and expire after one hour. Resetting a password revokes active sessions.",
          "Sessions are database-backed and can be revoked; sensitive actions require recent additional verification. Where you bind a Google identity to your account, the binding records the provider and a stable account identifier, never your Google password.",
        ],
      },
      {
        title: "Cookies and local storage",
        clauses: [
          "Essential cookies and storage used by the Service: an authentication session cookie; a language preference cookie; a signed billing-intent cookie (cr_billing_intent) that lives for 24 hours and carries the plan you selected on the pricing page; a short-lived signup completion ticket; state cookies used during Google sign-in and mailbox OAuth; a theme preference stored in local storage; and the cookies set by Cloudflare Turnstile.",
          "We do not use advertising cookies or third-party analytics trackers.",
        ],
      },
      {
        title: "International data transfers",
        clauses: [
          "The operator is an individual based in Harbin, Heilongjiang, China. Our primary production compute and database region is the United States (Virginia); Cloudflare and the other service providers listed above may process or route data in other jurisdictions such as the United States or the European Union.",
          "Where the GDPR or the UK GDPR applies to a transfer, the transfer relies on the Standard Contractual Clauses and the UK International Data Transfer Addendum. Those instruments have not been executed yet. Until they are, we limit cross-border transfers to the personal data described in this policy and we do not route data to additional jurisdictions beyond the providers listed above. This section is updated when each instrument takes effect.",
          "Where PIPL applies, we provide the standard contractual measures it recognizes for cross-border provision. You may request details of the current arrangements at support@oweline.com.",
        ],
      },
      {
        title: "Retention",
        clauses: [
          "Account and organization data: kept while your account is active. After you request deletion the data is removed within 24 months, except where a longer period is required by law.",
          "Invoice, customer and collection data: kept while your workspace is active; you can export it at any time. Operational collection records are removed within 90 days after the collection cycle ends.",
          "Verification codes, signup tickets and reset links: minutes to hours by design, deleted automatically on expiry or use and purged within 1 day.",
          "Security events: kept for 365 days so that repeated abuse attempts can be detected, then deleted; IP addresses are stored only as hashes.",
          "Suppression list entries: kept indefinitely so that opt-outs continue to be honored even after other data is removed. Provider event logs and finished webhook deliveries are removed after 90 days, and shareable audit reports after 30 days.",
          "Mailbox credentials: OAuth tokens and SMTP app passwords are kept while the mailbox connection is active, rotated when refreshed, and deleted from the active credential store when you disconnect the mailbox or delete the account.",
          "Billing and payment records: kept for 7 years, which is the period required by applicable accounting and tax law.",
        ],
      },
      {
        title: "Security measures",
        clauses: [
          "We apply encryption in transit and at rest, role-based access control within workspaces, additional verification for sensitive actions, optional multi-factor authentication, hashed credential storage, audit logging of security-relevant events, signed webhooks and least-privilege API scopes.",
          "No system is perfectly secure. If a security incident affects your personal data, we follow the incident process described in the Data Processing Agreement and applicable law.",
        ],
      },
      {
        title: "Your rights",
        clauses: [
          "Subject to the law that applies to you, you may have rights to access, correct, delete, port, restrict or object to the processing of your personal data, and to lodge a complaint with a supervisory authority.",
          "Under the GDPR or the UK GDPR, we respond to access requests within one month, extendable for complex requests with notice. You will not be discriminated against for exercising your rights.",
          "Under the CCPA/CPRA, you have the rights to know, delete, correct, and opt out of the sale or sharing of personal information. We do not sell or share personal information as those terms are defined by that law.",
          "Under PIPL, you have the rights to consult and copy your personal information, request correction or deletion, withdraw consent, obtain explanations, and have your account cancelled.",
          "Where another applicable law grants you stronger rights than described here, those rights apply. To exercise any right, contact support@oweline.com; we will verify your identity before acting on a request.",
        ],
      },
      {
        title: "Children",
        clauses: [
          "The Service is not directed to children and is available only to persons aged 18 or older. We do not knowingly process children's personal data.",
        ],
      },
      {
        title: "Changes and contact",
        clauses: [
          "We may update this policy. For material changes we will notify you by email or through the product before they take effect. Version history of your acceptance is kept in your account.",
          "For any question or request, contact support@oweline.com.",
        ],
      },
    ],
  },
  zh: {
    title: "隐私政策",
    updated: "最后更新：2026-11-07",
    intro:
      "本《隐私政策》说明：当你使用 Oweline 网页应用及相关服务（下称「本服务」）时，Oweline（欧维灵）——由独立开发者朱元辰运营、经营者所在地为中国黑龙江省哈尔滨市的软件产品（下称「我们」）——如何处理个人数据。本政策属于告知性文件：它描述处理活动，但其本身不构成同意，也不限制你的法定权利。联系方式：support@oweline.com。",
    sections: [
      {
        title: "我们是谁与适用范围",
        clauses: [
          "Oweline（欧维灵）由独立开发者朱元辰运营，经营者所在地为中国黑龙江省哈尔滨市。任何隐私问题或请求，均可通过 support@oweline.com 与我们联系。",
          "本政策覆盖本服务整体。当本服务按你的指示处理你的客户数据时，《数据处理协议》一并适用，并界定双方的角色。",
          "各语言版本如有冲突，以英文版本为准。",
        ],
      },
      {
        title: "我们处理的数据",
        clauses: [
          "账号数据：你的电子邮箱地址、密码（仅以加盐哈希存储）、启用时经加密的多因素密钥、登录方式（密码、邮箱验证码或 Google），以及记录你所接受或知悉的文件版本与时间的留痕。",
          "邮箱连接数据：服务商、主发件地址、授权范围、连接状态、Gmail 或 Microsoft 的加密 OAuth 访问令牌与刷新令牌，或邀请制 SMTP 服务商的加密授权码。Oweline 仅将这些连接用于发送，不读取邮箱内容。",
          "组织数据：工作区与品牌名称、你指定的账单或通知联系人，以及你配置的通知设置（邮件收件人、Telegram 配置、Slack webhook 地址）。",
          "Stripe 连接元数据：已连接 Stripe 账户的标识、连接标签与同步时间戳。连接凭据经加密存储。",
          "从你的 Stripe 账户导入的发票与客户数据：发票标识、金额、币种、状态、到期日、客户名称、账单邮箱、付款失败原因，以及从 Stripe 同步的客户 metadata 字段。",
          "催收配置与活动记录：你创建的规则（类别、时间偏移、条件、额外收件人）、催收事件、审批记录，以及已退订地址的抑制名单。",
          "投递数据：发送通道、服务商接受结果、服务商提供时的投递事件、退信、投诉、退订事件及运营复核记录。Gmail、Microsoft Graph 与 SMTP 可能只提供接受结果，不提供最终送达回执。",
          "安全与审计数据：登录、敏感操作验证等安全事件；IP 地址仅以哈希形式存储。",
          "试用与防滥用数据：试用开始记录，以及用于防止重复试用的规范化邮箱键。",
          "认证挑战数据：仅以键控哈希存储的邮箱验证码、其有效期与尝试次数，以及短时有效的注册完成票据。",
          "Webhook 配置数据：你登记的端点 URL、经加密存储的签名密钥，以及包含状态码的投递尝试记录。",
          "接受与授权记录：你所接受或知悉的文件版本、你对 Stripe 账户的连接确认，以及你对自动发送的授权（含你所授权规则与设置的快照），并附时间戳、使用方式与哈希后的 IP 地址。",
        ],
      },
      {
        title: "处理目的与法律基础",
        clauses: [
          "提供本服务：导入发票数据、生成与发送提醒、记录结果、产出报告。依据：履行我们与你的合同。",
          "账号安全与防滥用：身份认证、限流、人机校验、重复试用防范与安全日志。依据：我们维护安全服务的正当利益，以及在适用时的法定义务。",
          "计费：处理付款并保存扣款记录。依据：履行合同；依法保存记录。",
          "服务通信：关于你账号的事务性邮件、安全通知，以及你配置后经 Telegram 或 Slack 发送的通知。依据：履行合同；你的配置行为。",
          "产品改进：以汇总方式分析使用情况以提升可靠性。依据：我们的正当利益；为此目的对个人数据做汇总或最小化处理。",
          "法律合规：响应合法请求并依法保存记录。依据：法定义务。",
          "在《中华人民共和国个人信息保护法》（PIPL）适用时，相应依据为：订立、履行你作为一方当事人的合同所必需，以及该法承认的其他法定基础。",
        ],
      },
      {
        title: "数据控制者与处理者角色",
        clauses: [
          "对于你在催收工作流中指示本服务处理的客户数据，你是数据控制者（或依你适用法律处于同等地位的人），我们作为数据处理者，仅按你通过服务配置所表达的处理指示行事。《数据处理协议》规定了安全措施、子处理者与事件处置等细节。",
          "对于我们自身的账号、安全、试用与产品数据，我们是数据控制者，本政策直接适用于该等处理。",
        ],
      },
      {
        title: "服务提供方",
        clauses: [
          "Resend（邮件投递）：我们使用其投递事务性与催收邮件。它接收经本服务发送邮件的发件人、收件人、主题与正文。",
          "Creem（支付，记录商户）：其处理订阅付款与相关税费，并为该目的接收账单相关数据。",
          "Cloudflare Turnstile（人机校验）：其校验表单提交来自真人，并接收其自身隐私声明所述的数据。",
          "Telegram 与 Slack（通知）：在你于设置中配置端点后，它们仅接收你选择路由至其的通知内容。",
          "Google（登录）：当你使用 Google 登录时，你的 Google 账号身份（邮箱、姓名与已验证状态）被用于认证与账号创建。该身份数据同时受 Google 隐私政策管辖。除此之外，Google 不是你服务数据的接收方。",
          "Google 与 Microsoft（可选邮箱发送）：当你连接用于发送的 Gmail 或 Microsoft 邮箱时，相应服务商按其自身条款与隐私政策处理认证数据及经该邮箱发送的消息。Oweline 不通过这些连接读取收件箱内容。",
          "你的邮箱服务商（可选 SMTP 试点）：当你连接邀请制 SMTP 邮箱时，你选择的服务商处理你的账号凭据、认证元数据及经其发送的消息。SMTP 授权码可能同时拥有更广泛的邮箱访问权限；Oweline 以加密方式保存，并且仅用于发送。",
          "托管与基础设施：阿里云在美国（弗吉尼亚）提供 ECS 计算；我们的生产数据库（PostgreSQL）运行在同一台 ECS 实例上，并由阿里云 OSS 提供备份存储；Cloudflare 提供 DNS、CDN 与 WAF；GitHub 托管源代码与 CI。上述服务商可能在美国及其运营的其他地区处理数据。",
        ],
      },
      {
        title: "认证与登录数据",
        clauses: [
          "邮箱验证码以六位数字生成，仅以键控哈希存储，有效期 10 分钟并有次数上限。注册完成票据经签名、短时有效且单次使用。",
          "密码重置链接单次有效，1 小时后过期。重置密码会撤销活跃会话。",
          "会话由数据库支撑并可被撤销；敏感操作要求近期完成的附加验证。当你将 Google 身份绑定到账号时，绑定记录的是服务商与稳定的账号标识，绝不涉及你的 Google 密码。",
        ],
      },
      {
        title: "Cookie 与本地存储",
        clauses: [
          "本服务使用的必要 Cookie 与本地存储包括：认证会话 Cookie；语言偏好 Cookie；有效期为 24 小时的签名计费意图 Cookie（cr_billing_intent），用于携带你在定价页选择的计划；短时有效的注册完成票据；Google 登录及邮箱 OAuth 过程中使用的 state Cookie；存储于本地存储的主题偏好；以及 Cloudflare Turnstile 设置的 Cookie。",
          "我们不使用广告 Cookie 或第三方分析跟踪器。",
        ],
      },
      {
        title: "国际数据传输",
        clauses: [
          "运营者为独立开发者朱元辰，经营者所在地为中国黑龙江省哈尔滨市。我们的主要生产计算与数据库区域为美国（弗吉尼亚）；Cloudflare 及上文所列其他服务商可能在美国、欧盟或其他司法辖区处理或传输数据。",
          "在 GDPR 或英国 GDPR 适用于某项传输时，该传输依《标准合同条款》及英国《国际数据传输附录》执行。上述文书目前尚未签署；在签署完成前，跨境传输仅限本政策所述的个人数据，且不会将数据路由至上文所列服务商之外的司法辖区。每份文书生效后本节随之更新。",
          "在 PIPL 适用时，我们按其认可的标准合同措施进行跨境提供。你可以通过 support@oweline.com 请求了解现行安排的细节。",
        ],
      },
      {
        title: "保留期限",
        clauses: [
          "账号与组织数据：账号存续期间保留。你请求删除后，数据在 24 个月内移除，法律要求更长期限的除外。",
          "发票、客户与催收数据：工作区存续期间保留；你可随时导出。催收运行记录在催收周期结束后 90 天内移除。",
          "验证码、注册票据与重置链接：依设计仅在数分钟至数小时内有效，过期或使用后自动删除，并在 1 天内清理。",
          "安全事件：保留 365 天，以便识别重复的滥用尝试，之后删除；IP 地址仅以哈希形式存储。",
          "抑制名单条目：无限期保留，以确保在其他数据被移除后，退订选择仍持续得到尊重。服务商事件日志与已完成的 Webhook 投递记录在 90 天后移除，可分享的审计报告在 30 天后移除。",
          "邮箱凭据：OAuth 令牌与 SMTP 授权码在邮箱连接有效期间保留，并在刷新时轮换；当你断开邮箱或删除账号时，从有效凭据存储中删除。",
          "账单与支付记录：保留 7 年，即适用的会计与税务法律所要求的期限。",
        ],
      },
      {
        title: "安全措施",
        clauses: [
          "我们采用传输与静态加密、工作区内基于角色的访问控制、敏感操作附加验证、可选的多因素认证、凭据哈希存储、安全相关事件的审计日志、签名 Webhook 与最小权限 API 范围。",
          "任何系统都无法做到绝对安全。如安全事件影响你的个人数据，我们将按《数据处理协议》与适用法律所述的事件流程处置。",
        ],
      },
      {
        title: "你的权利",
        clauses: [
          "视适用于你的法律而定，你可能享有访问、更正、删除、可携带、限制或反对处理你的个人数据的权利，以及向监管机构投诉的权利。",
          "依 GDPR 或英国 GDPR，我们在一个月内响应访问请求；复杂请求可通知后延长。你行使权利不会受到歧视。",
          "依 CCPA/CPRA，你享有知情、删除、更正以及拒绝出售或共享个人信息的权利。我们不出售也不共享该法定义下的个人信息。",
          "依 PIPL，你享有查阅、复制其个人信息，请求更正、删除，撤回同意，要求解释说明，以及注销账号的权利。",
          "其他适用法律赋予你更强权利的，以该权利为准。行使任何权利请联系 support@oweline.com；我们在处理请求前会先验证你的身份。",
        ],
      },
      {
        title: "未成年人",
        clauses: [
          "本服务不面向未成年人，仅向年满 18 周岁的人员提供。我们不会在知情的情况下处理未成年人的个人数据。",
        ],
      },
      {
        title: "变更与联系",
        clauses: [
          "我们可能更新本政策。重大变更生效前，我们将通过邮件或产品内通知告知你。你的接受记录按版本保存在账号中。",
          "任何问题或请求，请联系 support@oweline.com。",
        ],
      },
    ],
  },
};
