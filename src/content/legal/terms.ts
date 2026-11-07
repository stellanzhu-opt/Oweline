import type { LegalDoc } from "./types";

export const TERMS: Record<"en" | "zh", LegalDoc> = {
  en: {
    title: "Terms of Service",
    updated: "Last updated: 2026-11-07",
    intro:
      'These Terms of Service ("Terms") form a binding agreement between you and Oweline ("欧维灵"), a software product operated by YUANCHEN ZHU, an individual based in Harbin, Heilongjiang, China ("Oweline", "we", "us", "our"). They govern your access to and use of the Oweline web application and related services (the "Service"). By creating an account or using the Service, you accept these Terms. Questions may be sent to support@oweline.com.',
    sections: [
      {
        title: "Agreement, parties and document hierarchy",
        clauses: [
          "Oweline is operated by YUANCHEN ZHU, an individual based in Harbin, Heilongjiang, China. References to “we”, “us” and “Oweline” in this document family mean that individual. You may contact us at support@oweline.com for any question about these Terms.",
          "Your use of the Service is governed by this document family: these Terms, the Acceptable Use Policy, the Privacy Policy, the Data Processing Agreement and the Refund and Cancellation Policy. Where the documents overlap, the following order of precedence applies, always subject to mandatory law that cannot be waived: first, any data-transfer mechanism executed between you and us; second, the Data Processing Agreement; third, the Refund and Cancellation Policy; fourth, the Acceptable Use Policy; and fifth, these Terms.",
          "The Privacy Policy is an informational notice. It describes how personal data is processed, but it does not by itself constitute consent to any processing operation, and nothing in it may be read as limiting your statutory rights.",
          "If a provision of any document in this family conflicts with a rule of mandatory law that applies to you, that rule prevails to the extent of the conflict and the remainder of the provision remains in force.",

          "Acceptance and records. You accept this document family by ticking the acceptance box when you create your account (or, for accounts created through Google sign-in, on the confirmation screen that follows). We keep a record of the version of each document you accepted or acknowledged, the time and the method. If we make a material change that reduces your rights or increases your obligations, we will ask you to confirm the new version after it takes effect, in addition to the advance notice described under Changes to these Terms.",
        ],
      },
      {
        title: "What the Service is",
        clauses: [
          "Oweline is software that helps you recover failed payments on invoices and subscriptions that you issue through your own Stripe account. The Service connects to your Stripe account under read-only authorization, imports invoice and payment-failure data, classifies failure reasons, prepares follow-up emails for your review or scheduled sending, records approvals and delivery outcomes, and produces recovery reports.",
          "Oweline is a communication and workflow tool. It is not a debt collection agency, a law firm, a credit reporting service, a payment processor or a guaranteed revenue service. We do not purchase or own receivables, and we do not pursue payment in our own name. Beyond sending the communications you configure, we do not act as your agent toward your customers.",
          "We do not move funds, alter invoice amounts, initiate payouts or take any payment action inside your Stripe account. Decisions to retry, refund, write off or escalate remain with you and, where applicable, Stripe.",
          "The Service processes the data you direct it to process. You remain responsible for the accuracy and lawfulness of the invoice, customer and configuration data you import or set up.",
        ],
      },
      {
        title: "Eligibility and authority",
        clauses: [
          "You must be at least 18 years old and able to form a binding contract to use the Service.",
          "If you use the Service on behalf of a company or other organization, you represent that you have the authority to bind that organization to this document family, and references to “you” in this document family mean that organization.",
          "You may authorize the individuals who work on billing, invoicing or accounts payable for your organization, and any other persons you designate, to use your workspace. You are responsible for their actions taken within the workspace.",
        ],
      },
      {
        title: "Accounts and security",
        clauses: [
          "You are responsible for the accuracy of your account information, for safeguarding your credentials, and for all activity that occurs under your account. You must notify us promptly of any unauthorized use.",
          "The Service supports multi-factor authentication and additional verification for sensitive actions, such as changing security settings, connecting or disconnecting a Stripe account, or exporting sensitive data. We strongly recommend enabling multi-factor authentication.",
          "We may require additional verification, or temporarily restrict an account, where we reasonably believe the account has been compromised or is being used in breach of this document family.",
        ],
      },
      {
        title: "Subscriptions, billing and quotas",
        clauses: [
          "The Service is offered on the Starter, Growth and Scale plans described on the pricing page at the time of your order. Plans may include a free trial; the features available during a trial are described in the product and may be limited in duration or volume.",
          "Only the plan, billing cycle and price configured in our systems determine your subscription and what you are charged. Prices are shown in United States dollars. Monthly, quarterly and annual cycles are available; quarterly and annual prices are discounted and are displayed both as a total charge and as a monthly equivalent.",
          "Subscriptions renew automatically at the end of each cycle unless you cancel before the period ends. Payments are processed by our merchant of record, Creem, which handles collection and applicable taxes. Your entitlement to paid features is provisioned by us once payment is confirmed.",
          "Each plan includes feature and volume limits, such as rules per category, recipients per email, connected Stripe accounts and invoiced volume. When usage approaches a limit you receive a warning; after a limit is reached you have a 14-day grace period with full functionality. After the grace period, new collection events for invoices beyond the limit pause, in-flight emails still complete, and upgrading your plan releases the pause automatically.",
          "If you downgrade to a plan with lower limits, rules above the new limit are deactivated in a defined order, remain visible but disabled, and their conditions are preserved. Downgrading does not delete your data.",
          "The first quarterly or annual payment charged to your account is eligible for a one-time full refund within 30 days as described in the Refund and Cancellation Policy. Payments made through a plan upgrade are not eligible for that refund window.",
          "A plan upgrade takes effect immediately when the upgrade payment succeeds, and the period you already paid for keeps its original end date; you are charged only the prorated difference for the remaining days. A downgrade or any billing cycle change takes effect at the end of the period you already paid for, and you complete one payment for the new plan on that date. If that payment does not arrive, the workspace becomes read-only and your data stays available for export.",
        ],
      },
      {
        title: "Stripe integration",
        clauses: [
          "The Service requires a read-only connection to your own Stripe account. You may connect either by providing an API key you generate or through Stripe's authorized connection flow. You represent and warrant that you are the authorized owner or administrator of every Stripe account you connect and that you have all rights necessary to grant the Service read access.",
          "Access is limited to the read-only scopes required to provide the Service. Connection credentials are stored encrypted and are used only to operate the Service.",
          "Removing a connection inside Oweline deletes our stored credential and stops data synchronization. It does not by itself revoke the authorization recorded in your Stripe dashboard. To revoke the authorization fully, remove it in Stripe as well; until then, any access already granted to that credential may persist under Stripe's own controls.",
          "Your use of Stripe is governed by your agreement with Stripe. We are not a party to that agreement and do not control Stripe's availability, retry behavior or fees.",

          "Connection confirmation. Before a live Stripe account is connected, we show what data will be read and for what purpose, and ask you to confirm your authority and your instruction. We keep a record of that confirmation. Connecting an account authorizes synchronization only; it does not by itself authorize any email to be sent.",
        ],
      },
      {
        title: "Customer communications and email sending",
        clauses: [
          "Reminder emails are sent to your customers on the basis of content and timing that you configure. As between you and us, you determine the purposes and means of processing the personal data of your recipients in these communications and are the controller (or the person holding an equivalent role under the law applicable to you) of that data; we provide the sending infrastructure and act as a processor (or in an equivalent role).",
          "The legal duties of the parties in relation to those communications are independent of each other. Neither party's compliance with its own obligations relieves the other party of any obligation, and neither party is responsible for a breach caused solely by the other.",
          "You are responsible for the lawfulness of contacting each recipient, including your legal basis for doing so; for accurate sender identification (From and Reply-To addresses); for ensuring that you control any custom sending domain you connect; for honoring opt-out requests; and for the accuracy of the content you configure.",
          "The Service provides compliance tools, including a suppression list for opt-outs, an approval queue, per-recipient limits and delivery records. You must review and approve messages wherever approval is required by your configuration.",
          "Reminder emails must relate to a genuine payment obligation arising from your own invoices or subscriptions. You must not include marketing, promotional or unrelated content in them.",
          "When a recipient opts out, the Service suppresses that address for future sends. You must not attempt to contact an opted-out recipient through other channels for the same payment-reminder purpose, and you remain responsible for any communication you cause to be sent outside the Service.",

          "Automatic sending authorization. Messages are sent only after you approve them individually, unless you enable automatic sending for a category of messages. When you enable it, we record the rules, templates, recipient settings and limits you authorized. Changes that widen what is authorized suspend automatic sending for the affected category until you confirm again; changes that narrow it do not. You can pause automatic sending at any time. Automatic sending is also paused during an enforcement suspension under the Acceptable Use Policy and does not resume until you confirm it again.",
        ],
      },
      {
        title: "Acceptable use",
        clauses: [
          "You must comply with the Acceptable Use Policy at all times. A breach of that policy is a material breach of these Terms.",
          "Where the Acceptable Use Policy defines a reporting, suspension, review and appeal process, that process governs how we respond to suspected violations.",
        ],
      },
      {
        title: "Privacy and data protection",
        clauses: [
          "For the customer data that you direct the Service to process, you are the controller and we act as the processor, as further described in the Data Processing Agreement. For our own account, security and product data, we are the controller.",
          "The Privacy Policy describes what personal data we process, on what bases, for how long and how you can exercise your rights.",
        ],
      },
      {
        title: "Third-party services",
        clauses: [
          "The Service relies on third-party services, including Stripe for account data, Creem for payments, Resend for managed email delivery, Cloudflare Turnstile for bot protection and, where you configure them, Google Gmail, Microsoft Graph, an invite-only SMTP provider, Telegram or Slack. Optional mailbox connections remain subject to the relevant provider's terms, quotas, administrator policies and availability.",
          "You must have authority to authorize every Gmail, Microsoft or SMTP mailbox you connect. SMTP authorization codes may carry broader permissions than sending alone. We may pause a mailbox or sending identity if authentication fails, the provider blocks it, a complaint or bounce threshold is reached, or provider policy requires review.",
          "A BYO-ESP connection does not permit you to bypass the upstream provider's acceptable-use, sending, domain-verification or data-processing requirements. You remain responsible for the From identity, message content and lawful basis for every recipient you contact.",
          "The availability, correctness and continued operation of those third-party services are outside our reasonable control. We are not liable for their failures, except to the extent a failure is caused by our breach of this document family or by matters within our reasonable control.",
          "Failures caused by settings that you control, such as an incorrect notification address or webhook URL, are not failures of a third-party service and do not give rise to our liability.",
        ],
      },
      {
        title: "Intellectual property and feedback",
        clauses: [
          "The Service, including its software, design, text and graphics, is owned by Oweline and its licensors and is protected by intellectual property law. Your business data remains yours.",
          "If you send us feedback or suggestions, you grant us a perpetual, irrevocable, royalty-free license to use them to improve the Service, without any obligation of attribution or compensation.",
        ],
      },
      {
        title: "Confidentiality",
        clauses: [
          "Each party must protect the other party's non-public information with no less than reasonable care and use it only to perform this document family. This duty does not apply to information that is or becomes public, is developed independently, or must be disclosed by law, provided that, where lawful, the disclosing party gives prior notice.",
        ],
      },
      {
        title: "Disclaimers",
        clauses: [
          "The Service is provided on an “as is” and “as available” basis without warranties of any kind, whether express, implied or statutory, including warranties of merchantability, fitness for a particular purpose and non-infringement.",
          "We do not warrant that the Service will be uninterrupted or error-free, nor do we warrant the accuracy of recovery estimates. Actual recovery depends on your customers' behavior, your invoice terms, Stripe's retry outcomes and other factors we do not control.",
        ],
      },
      {
        title: "Limitation of liability",
        clauses: [
          "To the maximum extent permitted by law, neither party is liable for indirect, incidental, special, consequential or punitive damages, or for lost profits, revenue or data, even if advised of the possibility of such damages.",
          "To the maximum extent permitted by law, each party's aggregate liability arising out of or relating to this document family is limited to the higher of: (a) the fees you paid for the Service in the 12 months before the event giving rise to the claim; and (b) 100 United States dollars.",
          "Nothing in this document family limits liability for fraud or intentional misconduct, for liability that cannot be excluded or limited under applicable law, or for the liability owed to data subjects as described in the Data Processing Agreement.",
        ],
      },
      {
        title: "Indemnities",
        clauses: [
          "You will defend and indemnify Oweline against third-party claims arising from: (a) the content or lawfulness of customer communications sent through the Service at your direction; (b) your breach of this document family, including the Acceptable Use Policy; or (c) your infringement of third-party rights.",
          "We will defend and indemnify you against third-party claims that the Service, as provided by us and used according to its documentation, infringes their intellectual property rights.",
          "Indemnification is conditional on prompt written notice of the claim, reasonable cooperation, and the indemnifying party controlling the defense. The indemnifying party may not settle a claim in a way that imposes obligations on the indemnified party without that party's written consent.",
        ],
      },
      {
        title: "Suspension",
        clauses: [
          "We may suspend sending functionality, or suspend or terminate your account, where you materially breach this document family, where your use creates legal or security risk to us or others, or where a law or a third-party provider requires it.",
          "Where feasible, we will notify you before suspension and give you a reasonable opportunity to remedy the breach, except where immediate action is necessary to prevent harm. The Acceptable Use Policy sets out the detailed process for policy-based enforcement.",
        ],
      },
      {
        title: "Cancellation, termination and data deletion",
        clauses: [
          "These outcomes are separate and must not be confused with one another. Cancellation is the end of a subscription; termination is the end of the contractual relationship; deletion is the permanent removal of data.",
          "Cancellation (you end your subscription): paid features and access remain until the end of the current period, after which the workspace becomes read-only. Cancellation does not trigger a refund except as provided in the Refund and Cancellation Policy, and it does not delete any data.",
          "Termination (either party ends the relationship for cause, or you stop using the Service permanently): paid features stop immediately and the workspace becomes read-only. Your data is retained so that you can export it, in accordance with the Privacy Policy, until you request deletion or it is removed under that policy.",
          "Deletion (you permanently remove your data): deleting your account permanently removes your personal data as described in the Privacy Policy. Deletion is a separate, irrevocable action that requires identity re-verification and is never triggered automatically by cancellation or termination.",
        ],
      },
      {
        title: "Changes to these Terms",
        clauses: [
          "We may update these Terms. For changes that materially reduce your rights or increase your obligations, we will notify you at least 30 days before they take effect, by email or through the product. Other changes take effect when published.",
          "If you do not accept an updated version, you may cancel your subscription before its effective date. Continued use after the effective date constitutes acceptance.",
          "Updating these Terms does not change any separate consent you have given for optional processing. Acceptance records are versioned separately in your account and are not superseded by a Terms update.",
        ],
      },
      {
        title: "Governing law and dispute resolution",
        clauses: [
          "These Terms are governed by the laws of the People's Republic of China, excluding its conflict-of-laws rules.",
          "International compliance framework. We operate the Service with regard to the following frameworks, as and where they apply to the data we process: Regulation (EU) 2016/679 (GDPR) and the UK GDPR, including their rules on international data transfers; the California Consumer Privacy Act as amended by the CPRA (CCPA/CPRA); the United States CAN-SPAM Act for commercial email practices; the United Kingdom Privacy and Electronic Communications Regulations (PECR); and the Personal Information Protection Law of the People's Republic of China (PIPL). Where a rule of one of these frameworks applies to you and cannot be waived, that rule prevails over any conflicting provision of this document family to the extent of the conflict. This section states our compliance orientation and does not imply that any specific instrument or certification has been executed unless this document family expressly says so.",
          "Before starting formal proceedings, the parties must attempt to resolve a dispute through friendly negotiation for 30 days from written notice. If negotiation fails, the dispute is submitted to the competent court at our principal place of business, or to an arbitration institution agreed by both parties in writing. This clause does not deprive you of any mandatory right to bring proceedings in your place of residence under consumer protection law.",
        ],
      },
      {
        title: "General provisions",
        clauses: [
          "This document family constitutes the entire agreement between you and Oweline regarding the Service and supersedes any prior understanding on that subject.",
          "If any provision is held unenforceable, the remainder continues in force, and the unenforceable provision is reformed to the minimum extent necessary.",
          "Our failure to enforce a provision is not a waiver of it. You may not assign this document family without our prior written consent; we may assign it in connection with a merger, reorganization or sale of assets, and will notify you.",
          "We may give notices by email to your account address or through the Service. The English version of this document family prevails over the Chinese version in case of conflict; the Chinese version is a faithful translation provided for convenience.",
        ],
      },
    ],
  },
  zh: {
    title: "服务条款",
    updated: "最后更新：2026-11-07",
    intro:
      "本《服务条款》（下称「本条款」）是你与 Oweline 之间具有约束力的协议。Oweline（欧维灵）是一款由独立开发者朱元辰运营的软件产品，经营者所在地为中国黑龙江省哈尔滨市（下称「Oweline」「我们」）。本条款适用于你对 Oweline 网页应用及相关服务（下称「本服务」）的访问与使用。创建账号或使用本服务，即表示你接受本条款。如有疑问，请联系 support@oweline.com。",
    sections: [
      {
        title: "协议、主体与文件层级",
        clauses: [
          "Oweline（欧维灵）由独立开发者朱元辰运营，经营者所在地为中国黑龙江省哈尔滨市。本文件体系中所称「我们」「Oweline」即指该独立开发者。你就本条款的任何问题可通过 support@oweline.com 与我们联系。",
          "你对本服务的使用受本文件体系约束：本条款、《可接受使用政策》《隐私政策》《数据处理协议》及《退款与取消政策》。文件内容重叠时，按以下优先级适用，且始终受不可排除的强制性法律约束：第一，双方已签署生效的数据传输机制；第二，《数据处理协议》；第三，《退款与取消政策》；第四，《可接受使用政策》；第五，本条款。",
          "《隐私政策》属于告知性文件。它描述个人数据如何被处理，但其本身不构成对任何处理活动的同意，亦不得被解释为限制你的法定权利。",
          "本文件体系中任何条款与你适用的强制性法律规则冲突的，该法律规则在冲突范围内优先适用，该条款的其余部分继续有效。",

          "「接受与留痕。你在创建账号时勾选接受框，即接受本文件体系（通过 Google 登录创建的账号，在其后的确认页完成）。我们保存你所接受或知悉的每份文件版本、时间与方式的记录。如我们作出减损你的权利或增加你的义务的重大变更，除「条款变更」章节所述的提前通知外，我们还会在新版本生效后请你予以确认。」",
        ],
      },
      {
        title: "本服务是什么",
        clauses: [
          "Oweline 是一款帮助你追回你通过自己的 Stripe 账户开具的发票与订阅中失败付款的软件。本服务以只读授权连接你的 Stripe 账户，导入发票与付款失败数据，对失败原因分类，生成供你审批或定时发送的跟进邮件，记录审批与投递结果，并产出回收报告。",
          "Oweline 是一款通信与工作流工具。它不是收账机构、律师事务所、征信服务、支付处理机构，也不承诺任何回收效果。我们不购买或持有应收账款，不以自己的名义追讨欠款；除发送你配置的通信外，我们也不作为你面向客户的代理人。",
          "我们不划转资金、不修改发票金额、不发起出款、不在你的 Stripe 账户内执行任何支付操作。重试、退款、核销或升级处置的决定，始终由你作出，或在适用时由 Stripe 作出。",
          "本服务处理你指示其处理的数据。你导入或配置的发票、客户与配置数据的准确性与合法性，始终由你负责。",
        ],
      },
      {
        title: "使用资格与代表权",
        clauses: [
          "你须年满 18 周岁并具备订立有约束力合同的能力，方可使用本服务。",
          "如你代表公司或其他组织使用本服务，你声明你有权限使该组织受本文件体系约束；本文件体系中所称「你」即指该组织。",
          "你可以授权为你所在组织处理账单、开票或应付账款的人员，以及你指定的其他人员，使用你的工作区。他们在工作区内的行为由你负责。",
        ],
      },
      {
        title: "账号与安全",
        clauses: [
          "你须对账号信息的准确性、凭据的保管以及账号下发生的一切活动负责。发现未经授权的使用，你应及时通知我们。",
          "本服务支持多因素认证以及针对敏感操作的附加验证，例如修改安全设置、连接或断开 Stripe 账户、导出敏感数据等。我们强烈建议你启用多因素认证。",
          "当我们有合理理由认为账号已被入侵或正被用于违反本文件体系时，我们可要求附加验证或临时限制该账号。",
        ],
      },
      {
        title: "订阅、计费与配额",
        clauses: [
          "本服务按你下单时定价页所展示的 Starter、Growth、Scale 三档计划提供。计划可能包含免费试用；试用期内可用的功能以产品内说明为准，并可能在时长或数量上受限。",
          "只有我们系统中所配置的计划、计费周期与价格决定你的订阅及应扣款项。价格以美元计价。可选月付、季付与年付；季付与年付享有折扣，展示时同时显示总扣款额与折合每月金额。",
          "除非你在周期结束前取消，订阅在每期结束时自动续费。款项由我们的记录商户（Merchant of Record）Creem 处理，由其负责收款与适用税费。款项确认后，由我们为你开通付费权益。",
          "每档计划包含功能与用量上限，例如每类规则数、每封邮件收件人数、可连接的 Stripe 账户数与开票额度。用量接近上限时你会收到预警；达到上限后你享有 14 天全功能宽限期。宽限期结束后，超出配额发票的新催收事件暂停，在途邮件仍会发送完毕；升级计划后暂停自动解除。",
          "降级到上限更低的计划时，超出新上限的规则按既定顺序停用，仍显示但处于停用状态，其条件予以保留。降级不会删除你的数据。",
          "你的账号被收取的第一笔季度或年度付款，可按《退款与取消政策》的约定在 30 天内获得一次性全额退款。通过套餐升级产生的付款不适用该退款窗口。",
          "套餐升级在升级付款成功后立即生效，已付费周期保持原来的结束日期，你只需为剩余天数支付按比例计算的差额。降级或任何计费周期变更在已付费周期结束时生效，并在该日期完成一次新套餐付款；若该笔付款未到账，工作区转为只读，数据仍可导出。",
        ],
      },
      {
        title: "Stripe 集成",
        clauses: [
          "本服务需要与你自己的 Stripe 账户建立只读连接。你可以通过提交自行生成的 API 密钥连接，也可以通过 Stripe 的授权连接流程连接。你声明并保证：你是你所连接的每个 Stripe 账户的授权所有者或管理员，且你有权授予本服务读取权限。",
          "访问权限仅限于提供本服务所需的只读范围。连接凭据经加密存储，且仅用于运行本服务。",
          "在 Oweline 内移除连接会删除我们存储的凭据并停止数据同步，但其本身并不撤销你 Stripe 控制面板中记录的授权。如需完整撤销授权，你还应在 Stripe 中移除该授权；在此之前，已授予该凭据的访问可能在 Stripe 自身的控制下继续存在。",
          "你使用 Stripe 受你与 Stripe 之间协议的约束。我们不是该协议的当事方，不控制 Stripe 的可用性、重试行为或费用。",

          "「连接确认。在连接 live 模式的 Stripe 账户之前，我们会说明将读取哪些数据、用于什么目的，并请你确认你的权限与处理指示。我们保存该确认的记录。连接账户仅授权同步，其本身不授权发送任何邮件。」",
        ],
      },
      {
        title: "客户通信与邮件发送",
        clauses: [
          "提醒邮件基于你配置的内容与时机发送给你的客户。在你与我们之间，由你决定对这些收件人个人数据的处理目的与方式，你是该等数据的数据控制者（或依你适用法律处于同等地位的人）；我们提供发送基础设施，作为数据处理者（或处于同等地位）行事。",
          "双方就该等通信承担的法律义务彼此独立。任何一方履行其自身义务，均不解除另一方的任何义务；任何一方均不对仅由另一方造成的违约承担责任。",
          "你须对以下事项负责：联系每位收件人的合法性（包括你的法律依据）、发件人标识（From 与 Reply-To 地址）的准确性、对所接入自定义发件域名的合法控制权、退订请求的处理，以及你所配置内容的准确性。",
          "本服务提供合规工具，包括用于退订的抑制名单、审批队列、收件人上限与投递记录。凡你的配置要求审批的，你须审核并批准相应消息。",
          "提醒邮件必须与你自己的发票或订阅所产生的真实付款义务相关。你不得在其中加入营销、推广或无关内容。",
          "收件人退订后，本服务会对该地址做抑制处理，后续发送不再包含它。你不得为同一付款提醒目的通过其他渠道联系已退订的收件人；你自行安排在服务之外发送的任何通信，责任由你承担。",

          "「自动发送授权。只有在你逐封批准后才会发送消息，除非你为某一类消息启用自动发送。启用时，我们记录你所授权的规则、模板、收件人设置与上限。扩大授权范围的变更会暂停该类别的自动发送，直至你再次确认；缩小范围的变更不受影响。你可以随时暂停自动发送。在依《可接受使用政策》暂停执行期间，自动发送一并暂停，恢复前需你再次确认。」",
        ],
      },
      {
        title: "可接受使用",
        clauses: [
          "你须始终遵守《可接受使用政策》。违反该政策即构成对本条款的重大违约。",
          "《可接受使用政策》规定了举报、暂停、复核与申诉流程的，该流程适用于我们对疑似违规行为的处置。",
        ],
      },
      {
        title: "隐私与数据保护",
        clauses: [
          "对于你指示本服务处理的客户数据，你是数据控制者，我们作为数据处理者行事，《数据处理协议》另有详细约定。对于我们自身的账号、安全与产品数据，我们是数据控制者。",
          "《隐私政策》说明我们处理哪些个人数据、依据哪些法律基础、保留多久，以及你如何行使你的权利。",
        ],
      },
      {
        title: "第三方服务",
        clauses: [
          "本服务依赖若干第三方服务，包括用于账户数据的 Stripe、用于支付的 Creem、用于托管邮件投递的 Resend、用于人机校验的 Cloudflare Turnstile，以及你在配置后使用的 Google Gmail、Microsoft Graph、邀请制 SMTP 服务商、Telegram 或 Slack。可选邮箱连接仍受相应服务商的条款、配额、管理员策略与可用性约束。",
          "你必须有权限授权所连接的每一个 Gmail、Microsoft 或 SMTP 邮箱。SMTP 授权码可能拥有超出发送范围的权限。若认证失败、服务商阻止、投诉或退信达到阈值，或供应商政策要求复核，我们可以暂停该邮箱或发件身份。",
          "BYO-ESP 连接不构成规避上游服务商可接受使用政策、发送政策、域名验证要求或数据处理要求的方式。你仍需对 From 身份、邮件内容以及联系每一位收件人的合法依据负责。",
          "上述第三方服务的可用性、正确性与持续运行不属于我们合理控制的范围。对于其故障我们不承担责任，但该故障由我们违反本文件体系或由我们合理控制范围内的事项造成的除外。",
          "由你控制的设置（例如错误的通知地址或 Webhook URL）导致的故障，不属于第三方服务故障，亦不产生我们的责任。",
        ],
      },
      {
        title: "知识产权与反馈",
        clauses: [
          "本服务（包括其软件、设计、文本与图形）由 Oweline 及其许可方拥有并受知识产权法律保护。你的业务数据仍归你所有。",
          "如你向我们提供反馈或建议，即授予我们一项永久、不可撤销、免版税的许可，供我们用于改进本服务，我们无须为此承担署名或补偿义务。",
        ],
      },
      {
        title: "保密",
        clauses: [
          "双方均应以不低于合理谨慎的标准保护对方的非公开信息，且仅将其用于履行本文件体系。该义务不适用于已公开或变为公开的信息、独立开发获得的信息，以及依法必须披露的信息；在合法的前提下，披露方应事先通知对方。",
        ],
      },
      {
        title: "免责声明",
        clauses: [
          "本服务按「现状」与「可用」的基础提供，不附带任何形式的保证，无论明示、默示或法定，包括适销性、特定用途适用性与不侵权的保证。",
          "我们不保证本服务不中断或无错误，也不保证回款估算的准确性。实际回收结果取决于你的客户行为、你的发票条款、Stripe 的重试结果以及我们无法控制的其他因素。",
        ],
      },
      {
        title: "责任限制",
        clauses: [
          "在法律允许的最大范围内，任何一方均不对间接、附带、特殊、后果性或惩罚性损害承担责任，亦不对利润、收入或数据损失承担责任，即使已被告知发生该等损害的可能性。",
          "在法律允许的最大范围内，任何一方因本文件体系产生或与之相关的累计责任总额，以下列两者中的较高者为限：(a) 你在引起索赔的事件发生前 12 个月内为本服务支付的费用；(b) 100 美元。",
          "本文件体系中的任何内容均不限制对欺诈或故意不当行为的责任、适用法律下不得排除或限制的责任，以及《数据处理协议》所述对数据主体承担的责任。",
        ],
      },
      {
        title: "赔偿",
        clauses: [
          "你应为 Oweline 辩护并使其免受以下第三方索赔的损害：(a) 按你的指示通过本服务发送的客户通信的内容或合法性；(b) 你违反本文件体系（包括《可接受使用政策》）的行为；或 (c) 你侵犯第三方权利的行为。",
          "我们应为你辩护并使你免受第三方就本服务（由我们提供且按其文档使用）侵犯其知识产权提出的索赔。",
          "赔偿义务以索赔的及时书面通知、合理配合以及赔偿方主导抗辩为条件。赔偿方未经被赔偿方书面同意，不得以给被赔偿方设定义务的方式和解。",
        ],
      },
      {
        title: "暂停",
        clauses: [
          "如你实质性违反本文件体系、你的使用给我们或他人带来法律或安全风险，或法律或第三方服务提供商要求，我们可暂停发送功能，或暂停、终止你的账号。",
          "在可行的情况下，我们会在暂停前通知你并给予合理的补救机会，但为防止损害而必须立即采取措施的除外。《可接受使用政策》规定了基于政策执行的详细流程。",
        ],
      },
      {
        title: "取消、终止与数据删除",
        clauses: [
          "上述三种结果相互独立，不得混淆。取消指订阅的结束；终止指合同关系的结束；删除指数据的永久移除。",
          "取消（你结束订阅）：付费功能与访问保留至当前周期结束，之后工作区转为只读。除《退款与取消政策》另有约定外，取消不触发退款，且不删除任何数据。",
          "终止（任何一方因对方违约解除关系，或你永久停止使用本服务）：付费功能立即停止，工作区转为只读。你的数据将按《隐私政策》保留，供你导出，直至你请求删除或按该政策移除。",
          "删除（你永久移除数据）：删除账号将按《隐私政策》的描述永久移除你的个人数据。删除是独立的、不可撤销的操作，需要重新验证身份，且绝不会因取消或终止而自动触发。",
        ],
      },
      {
        title: "条款变更",
        clauses: [
          "我们可能更新本条款。对实质性减损你的权利或增加你的义务的变更，我们将在生效前至少 30 天通过邮件或产品内通知告知你。其他变更自发布时生效。",
          "如你不接受更新后的版本，可在生效日前取消订阅。生效日之后继续使用本服务，即视为接受更新后的条款。",
          "更新本条款不改变你就可选处理另行作出的任何同意。接受记录在你的账号中单独按版本留痕，不会因本条款的更新而被取代。",
        ],
      },
      {
        title: "适用法律与争议解决",
        clauses: [
          "本条款受中华人民共和国法律管辖，但不适用其冲突法规则。",
          "国际合规框架。我们就所处理的数据，在相关框架适用于我们的范围内，参照以下框架运行本服务：《通用数据保护条例》（欧盟）2016/679（GDPR）与英国 GDPR（包括其国际数据传输规则）；经 CPRA 修订的美国《加州消费者隐私法》（CCPA/CPRA）；美国《CAN-SPAM 法案》关于商业电子邮件的规定；英国《隐私与电子通信条例》（PECR）；以及《中华人民共和国个人信息保护法》（PIPL）。上述框架中适用于你且不可放弃的规则，在冲突范围内优先于本文件体系中的任何冲突条款。本节仅表明我们的合规取向，除本文件体系明确说明外，不表示任何具体文书或认证已经签署。",
          "提起正式程序之前，双方应自书面通知之日起先通过友好协商解决争议，协商期为 30 天。协商不成的，争议提交我们主要营业地有管辖权的法院，或双方书面同意的仲裁机构。本条不影响你依据消费者保护法律在其居住地提起程序的强制性权利。",
        ],
      },
      {
        title: "一般条款",
        clauses: [
          "本文件体系构成你与 Oweline 就本服务达成的完整协议，并取代此前就同一事项达成的任何谅解。",
          "任何条款被认定不可执行的，其余条款继续有效，该条款在必要的最小范围内予以修正。",
          "我们未执行某一条款，不构成对该条款的放弃。未经我们事先书面同意，你不得转让本文件体系；我们可在合并、重组或资产出售时转让之，并将通知你。",
          "我们可以通过发送至你账号邮箱的邮件或通过本服务向你发出通知。本文件体系以英文版本为准；如中英文冲突，以英文为准。中文版本仅为便利而提供的忠实译本。",
        ],
      },
    ],
  },
};
