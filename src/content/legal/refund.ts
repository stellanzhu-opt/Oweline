import type { LegalDoc } from "./types";

export const REFUND: Record<"en" | "zh", LegalDoc> = {
  en: {
    title: "Refund and Cancellation Policy",
    updated: "Last updated: 2026-11-07",
    intro:
      'This Refund and Cancellation Policy ("Refund Policy") forms part of the agreement between you and Oweline ("欧维灵"), a software product operated by YUANCHEN ZHU, an individual based in Harbin, Heilongjiang, China ("we", "us"). It explains when subscriptions can be refunded, how cancellation works and what happens to your data afterwards. Payments are processed by our merchant of record, Creem. Contact: support@oweline.com.',
    sections: [
      {
        title: "Scope",
        clauses: [
          "This Refund Policy governs refunds and cancellations for paid subscriptions to the Service. It is subject to mandatory law. In case of conflict between language versions, the English version prevails.",
        ],
      },
      {
        title: "Billing cycles",
        clauses: [
          "The Service is billed monthly, quarterly or annually in United States dollars. Quarterly and annual prices are discounted and shown as both a total charge and a monthly equivalent.",
          "Subscriptions renew automatically at the end of each cycle unless you cancel before the period ends.",
        ],
      },
      {
        title: "First-term refund right",
        clauses: [
          "A “first qualifying long-cycle transaction” means the first quarterly or annual payment charged to your account, including the first payment made after switching from monthly billing to a longer cycle. Payments made through a plan upgrade are not first qualifying long-cycle transactions.",
          "The first qualifying long-cycle transaction on your account is eligible for a one-time full refund if you request it within 30 calendar days of the payment. This right applies once per account, regardless of plan changes in between.",
          "Only the first qualifying long-cycle transaction enjoys the 30-day refund window. Later quarterly or annual renewals, and payments made through upgrades, can only be cancelled to the end of their current period and are not refundable.",
        ],
      },
      {
        title: "Refund window",
        clauses: [
          "The window is 30 calendar days counted from the payment timestamp in Coordinated Universal Time (UTC). A request sent within the window is accepted even if we process it afterwards.",
        ],
      },
      {
        title: "How to request a refund",
        clauses: [
          "Send your request to support@oweline.com from the email address of your account, including the invoice reference and the reason for the request.",
          "We review every request on its merits.",
        ],
      },
      {
        title: "Review and processing",
        clauses: [
          "We respond to refund requests within 3 business days of receiving them. Approved refunds are executed manually in the Creem dashboard and confirmed to you by email.",
          "We do not quote bank posting times. Once a refund is issued, the time it takes to appear on your statement depends on your bank's own schedule.",
        ],
      },
      {
        title: "Effect of a refund",
        clauses: [
          "When a refund is executed, your subscription terminates immediately, paid features stop and the workspace becomes read-only.",
          "Your data is retained and remains exportable in accordance with the Privacy Policy until you request deletion.",
          "We record that the one-time first-term refund has been used on your account. A refund under this policy is not a deletion of your data.",
        ],
      },
      {
        title: "Upgrades and refunds",
        clauses: [
          "A plan upgrade takes effect immediately when the upgrade payment succeeds. The period you already paid for keeps its original end date; you are charged only the prorated difference for the days that are left.",
          "Payments made through upgrades are not eligible for the 30-day first-term refund window, whatever the plan or cycle involved. An upgraded subscription can only be cancelled to the end of its current period.",
          "The first-term refund right is unaffected by upgrades: it remains attached to the first qualifying long-cycle transaction charged to your account before any upgrade.",
        ],
      },
      {
        title: "Cancellation without refund",
        clauses: [
          "You can cancel your subscription at any time from the billing page. Cancellation stops the next renewal; access and paid features remain until the end of the period you have already paid for.",
          "Cancelling does not trigger a pro-rata refund and does not delete your data. After the period ends, the workspace becomes read-only and you can still export your data.",
        ],
      },
      {
        title: "Service failures",
        clauses: [
          "If a paid feature of the Service fails to perform and we cannot remedy it within a reasonable time, we will refund the unused portion of the affected period on request, regardless of the windows above.",
          "Failures of third-party services are assessed under the Terms of Service and this policy together.",
        ],
      },
      {
        title: "Chargebacks",
        clauses: [
          "If you believe a charge is wrong, contact us first at support@oweline.com; we will investigate promptly. Opening a chargeback without contacting us may result in suspension of the workspace while the dispute is resolved, as provided in the Terms of Service.",
        ],
      },
      {
        title: "Statutory rights and changes",
        clauses: [
          "Nothing in this Refund Policy limits mandatory rights you hold under the law that applies to you, including statutory withdrawal or cancellation rights for consumers.",
          "We may update this policy. Material changes are notified in advance in the same way as changes to the Terms of Service. For any question, contact support@oweline.com.",
        ],
      },
    ],
  },
  zh: {
    title: "退款与取消政策",
    updated: "最后更新：2026-11-07",
    intro:
      "本《退款与取消政策》（下称「本政策」）是你与 Oweline 之间协议的组成部分。Oweline（欧维灵）是由独立开发者朱元辰运营的软件产品，经营者所在地为中国黑龙江省哈尔滨市（下称「我们」）。本政策说明订阅何时可以退款、取消如何运作，以及之后你的数据如何处理。款项由我们的记录商户 Creem 处理。联系方式：support@oweline.com。",
    sections: [
      {
        title: "适用范围",
        clauses: [
          "本政策规范本服务付费订阅的退款与取消事宜，并受强制性法律约束。各语言版本如有冲突，以英文版本为准。",
        ],
      },
      {
        title: "计费周期",
        clauses: [
          "本服务按月、季度或年度以美元计费。季付与年付享有折扣，展示时同时显示总扣款额与折合每月金额。",
          "除非你在周期结束前取消，订阅在每期结束时自动续费。",
        ],
      },
      {
        title: "首次长周期退款权",
        clauses: [
          "「首次符合资格的长周期交易」指你的账号被收取的第一笔季度或年度付款，包括你从月付转为更长周期后的第一笔付款。通过套餐升级产生的付款不属于首次符合资格的长周期交易。",
          "你账号的首次符合资格的长周期交易，如你在付款后 30 个日历日内提出申请，可获得一次性全额退款。该权利每个账号仅可使用一次，期间更换计划不影响。",
          "只有首次符合资格的长周期交易享有 30 天退款窗口。此后的季度或年度续费，以及通过升级产生的付款，只能取消至其当前周期结束，不予退款。",
        ],
      },
      {
        title: "退款窗口",
        clauses: [
          "窗口为 30 个日历日，自付款时间戳（协调世界时，UTC）起算。在窗口内提出的申请均予受理，即使我们事后才处理。",
        ],
      },
      {
        title: "如何申请退款",
        clauses: [
          "请使用你账号的电子邮箱地址致函 support@oweline.com 提出申请，并附上发票编号与申请理由。",
          "我们会逐案审查每份申请。",
        ],
      },
      {
        title: "审核与处理",
        clauses: [
          "我们在收到退款申请后 3 个工作日内作出回应。获批的退款在 Creem 后台人工执行，并通过邮件向你确认。",
          "我们不预告到账时间。退款发出后，款项何时显示在你的对账单上，取决于你的银行自身的处理周期。",
        ],
      },
      {
        title: "退款后的效果",
        clauses: [
          "退款执行后，你的订阅立即终止，付费功能停止，工作区转为只读。",
          "你的数据按《隐私政策》保留并仍可导出，直至你请求删除。",
          "我们会记录该账号的一次性首次长周期退款已经使用。按本政策退款不等于删除你的数据。",
        ],
      },
      {
        title: "升级与退款",
        clauses: [
          "套餐升级在升级付款成功后立即生效。已付费的计费周期保持原来的结束日期，你只需为剩余天数支付按比例计算的差额。",
          "无论涉及何种计划或周期，通过升级产生的付款均不适用 30 天首次退款窗口。升级后的订阅只能取消至其当前周期结束。",
          "首次退款权不因升级而改变：它仍归属于你账号在任何升级之前被收取的首次符合资格的长周期交易。",
        ],
      },
      {
        title: "不退款的取消",
        clauses: [
          "你可以随时在账单页取消订阅。取消将停止下一次续费；已付费周期的访问与付费功能保留至该周期结束。",
          "取消不触发按比例退款，也不删除你的数据。周期结束后工作区转为只读，你仍可导出数据。",
        ],
      },
      {
        title: "服务故障",
        clauses: [
          "如本服务的某项付费功能无法正常履行且我们无法在合理时间内修复，应你的请求，我们将退还受影响周期中未使用部分的费用，不受上述窗口限制。",
          "第三方服务的故障，依《服务条款》与本政策一并评估。",
        ],
      },
      {
        title: "拒付",
        clauses: [
          "如你认为某笔扣款有误，请先通过 support@oweline.com 联系我们；我们会立即调查。未经联系即发起拒付，可能导致在争议解决期间工作区被暂停，具体按《服务条款》执行。",
        ],
      },
      {
        title: "法定权利与变更",
        clauses: [
          "本政策不限制你依据所适用法律享有的强制性权利，包括消费者的法定撤回或解除权。",
          "我们可能更新本政策。实质性变更将按《服务条款》变更的相同方式提前通知。如有疑问，请联系 support@oweline.com。",
        ],
      },
    ],
  },
};
