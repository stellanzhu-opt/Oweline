import type { LegalDoc } from "./types";

export const DPA: Record<"en" | "zh", LegalDoc> = {
  en: {
    title: "Data Processing Agreement",
    updated: "Last updated: 2026-11-07",
    intro:
      'This Data Processing Agreement ("DPA") forms part of the agreement between you and Oweline ("欧维灵"), a software product operated by YUANCHEN ZHU, an individual based in Harbin, Heilongjiang, China ("we", "us"). It governs our processing of personal data on your behalf when you use the Service, and it incorporates the annexes below. Contact: support@oweline.com.',
    sections: [
      {
        title: "Purpose and scope",
        clauses: [
          "This DPA applies where we process personal data on your behalf in the course of providing the Service, in particular the invoice, customer and collection data that the Service imports from your Stripe account and the messages it sends at your direction.",
          "This DPA is an integral part of the document family referred to in the Terms of Service and is subject to mandatory law. In case of conflict between language versions, the English version prevails.",
        ],
      },
      {
        title: "Roles of the parties",
        clauses: [
          "When you use the Service to process the personal data of your customers, you are the controller (or the person holding an equivalent role under the law applicable to you) and we act as the processor, acting only on your instructions.",
          "When we process our own account, security and product data, we act as the controller of that data; that processing is described in the Privacy Policy and is not governed by this DPA.",
          "You are responsible for ensuring that you have a valid legal basis for the processing you instruct, and for the lawfulness of the collection messages you configure.",
        ],
      },
      {
        title: "Instructions and compliance",
        clauses: [
          "We process personal data only on your documented instructions, which are your configuration of the Service, unless required to do otherwise by law; in that case we inform you before processing, unless the law prohibits it.",
          "Your documented instructions are expressed through (a) the configuration of the Service, (b) your individual approvals of messages, (c) your connection confirmations for Stripe accounts, and (d) your authorizations for automatic sending, each of which we record and keep in a form that can be saved and produced on request.",
          "You warrant that your instructions comply with applicable data protection law. We will notify you if an instruction appears to infringe that law.",
          "We immediately inform you if, in our opinion, an instruction infringes applicable data protection law.",
        ],
      },
      {
        title: "Confidentiality and personnel",
        clauses: [
          "Persons authorized to process personal data under this DPA are bound by confidentiality obligations and process the data only on our instructions.",
          "We ensure that persons authorized to process the data have committed themselves to confidentiality or are under an appropriate statutory obligation of confidentiality.",
        ],
      },
      {
        title: "Security of processing",
        clauses: [
          "We take the technical and organizational measures described in Annex B, taking into account the state of the art, the costs of implementation and the nature, scope, context and purposes of processing, as well as the risk to data subjects.",
          "You are responsible for configuring the Service securely, including enabling multi-factor authentication, restricting workspace roles and keeping your Stripe credentials safe.",
        ],
      },
      {
        title: "Sub-processors",
        clauses: [
          "We may engage the sub-processors listed in Annex C to support the Service. We impose the same data protection obligations on them as those set out in this DPA.",
          "We will notify you of intended changes to the sub-processor list before the change takes effect, giving you a reasonable period to object on reasonable grounds. If you object and we cannot provide the Service without the change, you may cancel the affected subscription.",
          "We remain fully liable to you for the performance of our sub-processors' data protection obligations.",
        ],
      },
      {
        title: "Assistance to you",
        clauses: [
          "Taking into account the nature of the processing, we assist you by appropriate technical and organizational measures, insofar as this is possible, in fulfilling your obligation to respond to requests from data subjects to exercise their rights.",
          "We assist you in ensuring compliance with your obligations regarding the security of processing, notification of breaches and data protection impact assessments, taking into account the information available to us.",
        ],
      },
      {
        title: "Security incidents",
        clauses: [
          "We notify you without undue delay after becoming aware of a personal data breach affecting data processed under this DPA, and in any event within 72 hours of awareness, through your account email.",
          "The notification includes, to the extent known: the nature of the breach, the categories and approximate number of data subjects and records concerned, the likely consequences, and the measures taken or proposed. We may provide information in phases.",
          "This duty is separate from your own obligations: where a breach affects your customers' data, you are responsible for notifying supervisory authorities and data subjects as required by the law applicable to you; where a breach affects our own account or product data, we perform our own statutory notification obligations.",
          "We record all personal data breaches, including the facts, effects and remedial action taken.",
        ],
      },
      {
        title: "International transfers",
        clauses: [
          "Where processing under this DPA involves a transfer of personal data to a country that is not recognized as providing an adequate level of protection, we carry out the transfer under an appropriate safeguard mechanism, as described in Annex D.",
          "We do not represent that any specific transfer instrument has been executed unless it is listed as executed in Annex D.",
        ],
      },
      {
        title: "Audits and records",
        clauses: [
          "You may verify our compliance with this DPA by reviewing the documentation we make available, which may include summaries of security audits, certifications and policies. Additional audits require our prior written approval, are limited in scope to this DPA and are carried out no more than once per year, except where a supervisory authority requires otherwise or after a security incident.",
          "We maintain a record of processing activities carried out under this DPA for the period required by applicable law.",
        ],
      },
      {
        title: "Liability, term and third-party rights",
        clauses: [
          "This DPA takes effect when you first use the Service and remains in force while we process personal data on your behalf. It ends when all such processing ends.",
          "The limitation of liability in the Terms of Service applies to this DPA, except that nothing in it limits the rights of data subjects who are third-party beneficiaries of this DPA to the extent provided by applicable law.",
          "On termination of the Service, we delete or return the personal data processed under this DPA, except where retention is required by law; the suppression list is retained so that opt-outs continue to be honored.",
        ],
      },
      {
        title: "Annex A: details of processing",
        clauses: [
          "Subject matter: automated recovery of failed payments on your invoices and subscriptions through reminder emails and related workflow features.",
          "Duration: for as long as you use the Service and until deletion under the Terms of Service.",
          "Categories of data subjects: your customers and billing contacts to whom reminders are addressed; your authorized users.",
          "Categories of data: invoice identifiers, amounts, currency, status, due dates; customer names, billing email addresses, payment failure reasons; customer metadata synced from Stripe; collection rules, events and approvals; delivery outcomes.",
          "Nature and purpose of processing: storage, classification, matching against configured rules, email dispatch and outcome recording.",
        ],
      },
      {
        title: "Annex B: technical and organizational measures",
        clauses: [
          "Encryption of personal data in transit (TLS) and at rest; hashing of passwords and IP addresses; encryption of connection credentials, webhook secrets and multi-factor secrets.",
          "Role-based access control within workspaces; additional verification for sensitive actions; optional multi-factor authentication for accounts.",
          "Audit logging of security-relevant events; rate limiting; bot protection on authentication forms.",
          "Session revocation and signed, expiring tokens for password reset and signup completion.",
          "Database backups are encrypted before upload to object storage and a restore drill into a scratch database is performed on a recurring schedule. The production database is a single instance without point-in-time recovery, which means the recoverable point in time is the most recent successful backup. This limitation is disclosed on this page and on request.",
        ],
      },
      {
        title: "Annex C: list of sub-processors",
        clauses: [
          "Resend: email delivery. Receives sender, recipient, subject and body of messages sent through the Service.",
          "Creem: payments and merchant of record. Receives billing-related data needed to process payments and taxes.",
          "Cloudflare Turnstile: bot protection on authentication forms. Processes data described in its own privacy notice.",
          "Telegram and Slack: notification routing, only after you configure an endpoint; they receive the notification content you choose to route.",
          "Google Gmail, Microsoft Graph and invite-only SMTP providers are optional sending endpoints selected and authorized by you. They are not engaged by us as sub-processors for your recipient data; the relevant provider terms and privacy notice govern its processing.",
          "Alibaba Cloud: ECS compute in the United States (Virginia), where the production PostgreSQL database is hosted on the same ECS instance, plus OSS backup storage.",
          "Cloudflare: DNS, CDN and WAF.",
          "GitHub: source code hosting and CI.",
        ],
      },
      {
        title: "Annex D: transfer framework",
        clauses: [
          "The operator is an individual based in Harbin, Heilongjiang, China. Primary production compute and database processing takes place in the United States (Virginia); sub-processors may process data in other jurisdictions.",
          "Cross-border transfers rely on the Standard Contractual Clauses together with the UK International Data Transfer Addendum. These instruments have not been executed yet, and this annex does not claim that they have. Until each instrument takes effect, transfers are limited to the personal data listed in Annex B and to the providers listed in Annex C. This annex records the effective date of every instrument as it is executed.",
        ],
      },
    ],
  },
  zh: {
    title: "数据处理协议",
    updated: "最后更新：2026-11-07",
    intro:
      "本《数据处理协议》（下称「本协议」）是你与 Oweline 之间协议的组成部分。Oweline（欧维灵）是由独立开发者朱元辰运营的软件产品，经营者所在地为中国黑龙江省哈尔滨市（下称「我们」）。本协议约束我们在你使用本服务过程中代表你处理个人数据的行为，并包含下述附件。联系方式：support@oweline.com。",
    sections: [
      {
        title: "目的与范围",
        clauses: [
          "本协议适用于我们在提供本服务过程中代表你处理个人数据的情形，特别是本服务从你的 Stripe 账户导入的发票、客户与催收数据，以及按你的指示发送的消息。",
          "本协议是《服务条款》所述文件体系的组成部分，并受强制性法律约束。各语言版本如有冲突，以英文版本为准。",
        ],
      },
      {
        title: "双方角色",
        clauses: [
          "当你使用本服务处理你的客户的个人数据时，你是数据控制者（或依你适用法律处于同等地位的人），我们作为数据处理者，仅按你的指示行事。",
          "当我们处理我们自身的账号、安全与产品数据时，我们是该等数据的控制者；该处理在《隐私政策》中描述，不受本协议约束。",
          "你须确保你所指示的处理具有有效的法律依据，并对你配置的催收消息的合法性负责。",
        ],
      },
      {
        title: "处理指示与合规",
        clauses: [
          "我们仅按你的书面指示——即你对本服务的配置——处理个人数据，法律另有要求的除外；在法律要求的情况下，我们会在处理前告知你，法律禁止的除外。",
          "你的书面指示通过以下方式表达：(a) 对本服务的配置；(b) 你对消息的逐封批准；(c) 你对 Stripe 账户的连接确认；(d) 你对自动发送的授权。我们对每一项均予记录，并以可保存、可应请求提供的形式保留。",
          "你保证你的指示符合适用的数据保护法律。如某项指示看似违反该法律，我们将通知你。",
          "如我们认为某项指示违反适用的数据保护法律，我们会立即告知你。",
        ],
      },
      {
        title: "保密与人员",
        clauses: [
          "依本协议获准处理个人数据的人员受保密义务约束，且仅按我们的指示处理数据。",
          "我们确保获准处理数据的人员已作出保密承诺，或处于适当的法定保密义务之下。",
        ],
      },
      {
        title: "处理安全",
        clauses: [
          "我们采取附件 B 所述的技术与组织措施，同时考虑技术水平、实施成本以及处理的性质、范围、语境与目的，以及其对数据主体的风险。",
          "你负责安全地配置本服务，包括启用多因素认证、限制工作区角色以及妥善保管你的 Stripe 凭据。",
        ],
      },
      {
        title: "子处理者",
        clauses: [
          "我们可以聘用附件 C 所列的子处理者支持本服务。我们对其施加与本协议相同的数据保护义务。",
          "子处理者名单如有变更，我们会在变更生效前通知你，并在合理理由下给予你合理的异议期。你提出异议且我们无法在不变更的情况下继续提供服务的，你可以取消受影响的订阅。",
          "对我们子处理者履行数据保护义务的表现，我们向你承担全部责任。",
        ],
      },
      {
        title: "对你的协助",
        clauses: [
          "考虑到处理的性质，在我们能力范围内，我们通过适当的技术与组织措施，协助你履行响应数据主体行使权利请求的义务。",
          "考虑到我们所掌握的信息，我们协助你履行关于处理安全、泄露通知与数据保护影响评估方面的义务。",
        ],
      },
      {
        title: "安全事件",
        clauses: [
          "在知悉影响本协议项下所处理数据的个人数据泄露后，我们会在无不当迟延的情况下——最迟不超过知悉后 72 小时——通过你的账号邮箱通知你。",
          "在已知范围内，通知内容包括：泄露的性质、涉及的数据主体与记录的类别及大致数量、可能造成的后果，以及已采取或拟采取的措施。我们可分阶段提供信息。",
          "该义务与你的义务相互独立：泄露涉及你客户数据的，由你按你所适用的法律负责通知监管机构与数据主体；泄露涉及我们自身账号或产品数据的，由我们履行自身的法定通知义务。",
          "我们记录所有个人数据泄露事件，包括事实、影响与补救措施。",
        ],
      },
      {
        title: "国际传输",
        clauses: [
          "本协议项下的处理涉及向未被认定提供充分保护水平的国家传输个人数据时，我们按附件 D 所述的适当保障机制进行传输。",
          "除附件 D 已列为已签署的文书外，我们不声称任何具体传输文书已经签署。",
        ],
      },
      {
        title: "审计与记录",
        clauses: [
          "你可以通过查阅我们提供的文档核验我们对本协议的遵守情况，其中可能包括安全审计、认证与政策的摘要。额外审计须经我们事先书面同意，范围限于本协议，且每年不超过一次，监管机构另有要求或发生安全事件的除外。",
          "我们按适用法律要求的期限，保存本协议项下处理活动的记录。",
        ],
      },
      {
        title: "责任、期限与第三方权利",
        clauses: [
          "本协议自你首次使用本服务时生效，并在我方代表你处理个人数据期间持续有效；该处理全部结束时终止。",
          "《服务条款》中的责任限制适用于本协议，但在适用法律规定的范围内，本协议的第三方受益人（数据主体）的权利不因此受限。",
          "本服务终止后，我们删除或返还本协议项下处理的个人数据，法律要求保留的除外；抑制名单将予以保留，以确保退订选择持续得到尊重。",
        ],
      },
      {
        title: "附件 A：处理详情",
        clauses: [
          "处理主题：通过提醒邮件及相关工作流功能，对你的发票与订阅中的失败付款进行自动化追回。",
          "期限：你使用本服务期间，直至按《服务条款》删除数据为止。",
          "数据主体类别：你的客户与接收提醒的账单联系人；你的授权使用者。",
          "数据类别：发票标识、金额、币种、状态、到期日；客户名称、账单邮箱、付款失败原因；从 Stripe 同步的客户 metadata；催收规则、事件与审批；投递结果。",
          "处理的性质与目的：存储、分类、与所配置规则匹配、邮件发送与结果记录。",
        ],
      },
      {
        title: "附件 B：技术与组织措施",
        clauses: [
          "个人数据传输（TLS）与静态加密；密码与 IP 地址哈希存储；连接凭据、Webhook 密钥与多因素密钥加密。",
          "工作区内基于角色的访问控制；敏感操作附加验证；账号可选的多因素认证。",
          "安全相关事件的审计日志；限流；认证表单的人机校验。",
          "会话撤销；密码重置与注册完成使用经签名、会过期的令牌。",
          "数据库备份在上传至对象存储前即完成加密，并定期执行恢复演练（在临时数据库中验证）。在审核阶段，生产数据库为单实例且不具备时间点恢复能力；该限制会在公开上线前向客户披露。",
        ],
      },
      {
        title: "附件 C：子处理者名单",
        clauses: [
          "Resend：邮件投递。接收经本服务发送邮件的发件人、收件人、主题与正文。",
          "Creem：支付与记录商户。接收处理付款与税费所需的账单相关数据。",
          "Cloudflare Turnstile：认证表单人机校验。处理其自身隐私声明所述的数据。",
          "Telegram 与 Slack：通知路由，仅在你配置端点后使用；接收你选择路由的通知内容。",
          "Google Gmail、Microsoft Graph 与邀请制 SMTP 服务商是经你选择并授权的可选发送端点，不属于我们为你的收件人数据聘请的子处理者；其处理活动受相应服务商条款与隐私声明约束。",
          "阿里云：在美国（弗吉尼亚）提供 ECS 计算，生产 PostgreSQL 数据库部署在同一台 ECS 实例上，并以 OSS 提供备份存储。",
          "Cloudflare：DNS、CDN 与 WAF。",
          "GitHub：源代码托管与 CI。",
        ],
      },
      {
        title: "附件 D：传输框架",
        clauses: [
          "运营者为独立开发者朱元辰，经营者所在地为中国黑龙江省哈尔滨市。主要生产计算与数据库处理位于美国（弗吉尼亚）；子处理者可能在其他司法辖区处理数据。",
          "跨境传输依赖《标准合同条款》及英国《国际数据传输附录》。上述文书目前尚未签署，本附件亦不声称其已签署。在每份文书生效前，跨境传输仅限附件 B 所列个人数据与附件 C 所列服务商。本附件在每份文书实际签署后记录其生效日期。",
        ],
      },
    ],
  },
};
