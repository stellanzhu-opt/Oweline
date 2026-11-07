import type { LegalDoc } from "./types";

export const AUP: Record<"en" | "zh", LegalDoc> = {
  en: {
    title: "Acceptable Use Policy",
    updated: "Last updated: 2026-11-07",
    intro:
      'This Acceptable Use Policy ("AUP") forms part of the agreement between you and Oweline ("欧维灵"), a software product operated by YUANCHEN ZHU, an individual based in Harbin, Heilongjiang, China ("we", "us"). It defines what the Service may and may not be used for, and how we handle suspected violations. Contact: support@oweline.com.',
    sections: [
      {
        title: "Scope",
        clauses: [
          "This AUP applies to every use of the Service, including all content you configure, all messages sent through the Service and all connected Stripe accounts. A breach of this AUP is a material breach of the Terms of Service.",
          "In case of conflict between language versions, the English version prevails.",
        ],
      },
      {
        title: "Authorized users",
        clauses: [
          "You may authorize the individuals who work on billing, invoicing or accounts payable for your organization, and any other persons you designate, to use your workspace. They act under your responsibility.",
          "You are responsible for your authorized users' compliance with this AUP and must revoke their access when they no longer need it.",
        ],
      },
      {
        title: "Prohibited uses",
        clauses: [
          "You must not use the Service to send messages that are unlawful, deceptive, threatening, harassing, defamatory or that infringe the rights of others, including intellectual property and privacy rights.",
          "You must not use the Service to send content unrelated to genuine payment obligations arising from your own invoices or subscriptions, including marketing, political or fundraising content.",
          "You must not misrepresent the sender identity, impersonate another person or company, conceal the purpose of a message, or connect a sending domain that you are not authorized to control.",
          "You must not attempt to circumvent usage limits, quotas, the suppression list, rate limits or other technical controls of the Service, and must not probe or disrupt the Service or its infrastructure.",
          "You must not connect a Stripe account you are not authorized to administer, and must not use the Service with data obtained unlawfully.",
          "You must not connect an email mailbox or domain you do not own or have authority to manage. You must not use a BYO-ESP connection or mailbox credential to evade an upstream provider's acceptable-use policy, sending limits or domain-verification requirements.",
        ],
      },
      {
        title: "Regulated industries",
        clauses: [
          "The first launch of the Service does not support use cases that are subject to financial, lending, debt settlement, insurance claims or medical regulation, including collection of debts purchased from third parties, litigation demands and any communication governed by debt-collection statutes.",
          "Holding a license or registration in a regulated industry does not constitute approval by us, by any managed or mailbox email provider, or by our merchant of record Creem. The upstream policies of those providers apply to your use of the Service regardless of your licenses.",
          "If you are unsure whether your use case falls into a regulated category, contact us at support@oweline.com before connecting your Stripe account.",
        ],
      },
      {
        title: "Messaging rules",
        clauses: [
          "Every message sent through the Service must relate to a genuine payment obligation arising from your own invoices or subscriptions, and must identify you accurately as the sender with a working Reply-To address.",
          "Automated sending may be enabled only after you have reviewed the messages for the relevant category and recorded your authorization in the Service.",
          "You must honor opt-out requests. The Service maintains a suppression list for this purpose, and you must not contact an opted-out recipient through other channels for the same purpose.",
          "You must review messages wherever your configuration requires approval, and must not enable automated sending for content that requires your review but has not received it.",
        ],
      },
      {
        title: "Reporting and enforcement",
        clauses: [
          "Suspected violations may be reported to support@oweline.com. We also monitor for patterns consistent with abuse, such as unusual bounce rates or spam complaints.",
          "Where we have a reasonable basis to believe this AUP has been breached, we may pause sending for the affected workspace while we investigate. Pausing is a protective measure and is not a final determination.",
          "We will notify you of the suspension, the reported conduct and the measures required to cure it, within 2 business days of the suspension where feasible. Immediate notification may be delayed where the law or an investigation requires it.",
          "Automatic sending authorizations for the affected workspace are suspended during a pause under this policy and require your fresh confirmation before they resume.",
          "You have 5 business days from the notice to respond and to remedy the violation. After your response, we review the matter and decide whether to restore sending, impose conditions, or terminate the account under the Terms of Service.",
          "We will communicate the outcome to you in writing. Data is retained during the process in accordance with the Privacy Policy.",
        ],
      },
      {
        title: "Appeals",
        clauses: [
          "If you disagree with an enforcement decision, you may appeal by replying to the notice or writing to support@oweline.com within 15 business days of the decision.",
          "We review appeals promptly and answer within 3 business days of receiving a complete appeal. Our answer states the reasons for the final decision.",
        ],
      },
      {
        title: "Changes",
        clauses: [
          "We may update this AUP to reflect changes in law, upstream provider policies or the Service. Material changes that reduce your rights are notified in advance in the same way as changes to the Terms of Service. Continued use after the effective date constitutes acceptance.",
        ],
      },
    ],
  },
  zh: {
    title: "可接受使用政策",
    updated: "最后更新：2026-11-07",
    intro:
      "本《可接受使用政策》（下称「本政策」）是你与 Oweline 之间协议的组成部分。Oweline（欧维灵）是由独立开发者朱元辰运营的软件产品，经营者所在地为中国黑龙江省哈尔滨市（下称「我们」）。本政策界定本服务可以用于什么、不得用于什么，以及我们对疑似违规行为的处理方式。联系方式：support@oweline.com。",
    sections: [
      {
        title: "适用范围",
        clauses: [
          "本政策适用于对本服务的一切使用，包括你配置的全部内容、经本服务发送的全部消息以及全部已连接的 Stripe 账户。违反本政策即构成对《服务条款》的重大违约。",
          "各语言版本如有冲突，以英文版本为准。",
        ],
      },
      {
        title: "授权使用者",
        clauses: [
          "你可以授权为你所在组织处理账单、开票或应付账款的人员，以及你指定的其他人员，使用你的工作区。他们在你的责任范围内行事。",
          "你须对授权使用者遵守本政策负责，并在其不再需要访问时及时撤销其权限。",
        ],
      },
      {
        title: "禁止用途",
        clauses: [
          "你不得利用本服务发送违法、欺诈、威胁、骚扰、诽谤的消息，或侵犯他人权利（包括知识产权与隐私权）的消息。",
          "你不得利用本服务发送与你自己的发票或订阅所产生的真实付款义务无关的内容，包括营销、政治或募捐内容。",
          "你不得伪造发件人身份、冒充他人或企业、隐瞒消息的真实目的，或接入你无权控制的自定义发件域名。",
          "你不得试图绕过用量上限、配额、抑制名单、限流或本服务的其他技术控制，也不得探测或破坏本服务及其基础设施。",
          "你不得连接你无权管理的 Stripe 账户，也不得以非法途径取得的数据使用本服务。",
          "你不得连接你未拥有或无权管理的邮箱或域名。你不得利用 BYO-ESP 连接或邮箱凭据规避上游服务商的可接受使用政策、发送限额或域名验证要求。",
        ],
      },
      {
        title: "受监管行业",
        clauses: [
          "本服务首发阶段不支持受金融、借贷、债务和解、保险理赔或医疗监管约束的使用场景，包括对从第三方受让债权的追讨、诉讼类催告，以及任何受债务催收法规管辖的通信。",
          "持有受监管行业的牌照或登记，不构成我们、任何托管或邮箱发信服务商、或我们的记录商户 Creem 的许可。上述服务商的上游政策在你使用本服务时始终适用，与你的牌照无关。",
          "如你不确定你的使用场景是否属于受监管类别，请在连接 Stripe 账户前通过 support@oweline.com 咨询我们。",
        ],
      },
      {
        title: "消息规则",
        clauses: [
          "经本服务发送的每条消息，都必须与你自己的发票或订阅所产生的真实付款义务相关，并须以可用的 Reply-To 地址准确标识你为发件人。",
          "只有在你审阅相关类别的消息并在本服务中记录你的授权之后，方可启用自动发送。",
          "你必须尊重退订请求。本服务为此维护抑制名单；对于同一目的，你不得通过其他渠道联系已退订的收件人。",
          "凡你的配置要求审批的消息，你必须审核；对需要你审核但尚未获得审批的内容，你不得启用自动发送。",
        ],
      },
      {
        title: "举报与执行",
        clauses: [
          "疑似违规行为可举报至 support@oweline.com。我们也会监测与滥用相吻合的模式，例如异常的退信率或垃圾投诉率。",
          "当我们有合理依据认为本政策已被违反时，可在调查期间暂停受影响工作区的发送。暂停属于保护性措施，不是最终认定。",
          "我们会在暂停后可行的情况下 2 个工作日内通知你暂停事项、被举报的行为以及纠正所需的措施。在法律要求或调查需要时，立即通知可以延后。",
          "依本政策暂停期间，受影响工作区的自动发送授权一并暂停；恢复前需你重新确认。",
          "自通知发出之日起，你有 5 个工作日作出回应并纠正违规行为。收到回应后，我们将复核该事项，并决定恢复发送、附加条件恢复，或依《服务条款》终止账号。",
          "我们将以书面形式向你告知处理结果。处理期间数据按《隐私政策》保留。",
        ],
      },
      {
        title: "申诉",
        clauses: [
          "如你不认同执行决定，可在决定作出后 15 个工作日内，通过回复通知或致函 support@oweline.com 提出申诉。",
          "我们会尽快复核申诉，并在收到完整申诉后 3 个工作日内答复。答复将说明最终决定的理由。",
        ],
      },
      {
        title: "变更",
        clauses: [
          "为反映法律、上游服务商政策或本服务的变化，我们可能更新本政策。实质性减损你权利的变更，将按《服务条款》变更的相同方式提前通知。生效日后继续使用即视为接受。",
        ],
      },
    ],
  },
};
