import type { Lang } from "@/i18n";
import type { DocGroup } from "./types";

export const billingData: Record<Lang, DocGroup> = {
  en: {
    id: "billing-data",
    title: "Billing & data",
    description: "Read the workspace, export invoices, understand quotas and change plans.",
    items: [
      {
        slug: "reading-dashboard",
        title: "Reading the workspace",
        summary: "What each Overview area answers.",
        minutes: 4,
        figure: "overview",
        intro: "Overview is the page you open first every day: how much money is stuck, how bad it is, and what is waiting for you.",
        sections: [
          { heading: "The four core areas", paragraphs: [
            "Outstanding total with aging buckets (0-30 / 31-60 / 61+ days) - how much is overdue.",
            "Failure counts by category - why invoices fail.",
            "Legacy payment grouping by Oweline follow-up observed within 14 days before payment.",
            "Pending approvals - how many items need a decision today.",
          ] },
          { heading: "When data updates", paragraphs: [
            "With a webhook secret configured, failures arrive within minutes. Otherwise data refreshes on the reconciliation schedule. Click Sync now on Overview to pull immediately.",
          ] },
        ],
        faq: [
          { q: "Numbers do not match my Stripe dashboard?", a: "Check the last sync time. Oweline aggregates a read-only copy of Stripe data; it never modifies anything in Stripe." },
        ],
      },
      {
        slug: "invoices-export",
        title: "Invoices & CSV export",
        summary: "Filter overdue invoices and download the current view.",
        minutes: 3,
        figure: "invoices",
        intro: "The Invoices page lists every invoice synced for your organization, filterable by status.",
        sections: [
          { heading: "Find the invoice", steps: [
            { title: "Open Invoices", detail: "Use the status filter (overdue / paid / dispute) to narrow the list." },
            { title: "Read a row", detail: "Customer, amount, due date and current status. Open a row for details." },
          ] },
          { heading: "Export CSV", steps: [
            { title: "Click Export CSV", detail: "The browser downloads the current filtered result." },
            { title: "Open in your spreadsheet", detail: "The file is plain CSV - ready for secondary analysis." },
          ] },
        ],
        faq: [
          { q: "Why is an invoice missing?", a: "It must belong to a Stripe account connected to this organization and the sync must have completed. Click Sync now and check again." },
        ],
      },
      {
        slug: "quota-grace",
        title: "Quota & the 14-day grace",
        summary: "Warning at 80%, full features for 14 days past the limit.",
        minutes: 4,
        figure: "quota",
        intro: "Quota counts the monthly invoiced total across every Stripe account connected to your organization. Limits: Starter $40k, Growth $200k, Scale per contract.",
        sections: [
          { heading: "The three stages", paragraphs: [
            "Below 80% everything runs normally. At 80% the workspace shows a warning and notifies you by email/Telegram.",
            "Past 100% a 14-day grace period starts. A countdown appears and every feature stays available.",
            "After the grace period: in-flight emails finish; new over-quota invoices stop generating dunning events; new rules and imports pause. Held invoices are listed on Overview and Billing.",
          ] },
          { heading: "Recovering", paragraphs: [
            "After a successful upgrade payment the system clears the hold automatically and the next cycle regenerates the held events. You do not need to re-run anything.",
          ] },
        ],
        faq: [
          { q: "Will emails stop mid-flight?", a: "No. Already in-flight messages are unaffected. Only new over-quota invoices stop generating events." },
        ],
      },
      {
        slug: "plans-upgrade",
        title: "Plans & upgrading",
        summary: "Compare tiers on Billing and upgrade when a limit bites.",
        minutes: 4,
        figure: "billing",
        intro: "The Billing page shows all three tiers against your current billing cycle. An active trial uses Growth entitlements. Growth adds segment conditions, more Stripe accounts, Slack, report export and higher limits.",
        sections: [
          { heading: "Upgrade inside the same cycle", steps: [
            { title: "Pick tier and cycle", detail: "Billing page, monthly / quarterly / annual." },
            { title: "Read the estimate", detail: "The dialog shows the unused part of your current tier, the price of the new tier for the days you have left, and the total." },
            { title: "Pay the difference", detail: "The new tier unlocks once the payment is confirmed. Your current period keeps its original end date." },
            { title: "Check unlocked features", detail: "The conditions editor on Rules and extra connection slots on Settings open right away." },
          ] },
          { heading: "Locked features stay visible", paragraphs: [
            "Every subscription feature remains visible on its normal page. When your plan does not include it, the card explains the requirement and opens an upgrade prompt. The server still checks the same entitlement before any write.",
          ] },
          { heading: "Downgrades and cycle changes", paragraphs: [
            "A downgrade or a billing cycle change takes effect at the end of the period you already paid for. Nothing is charged today and nothing is refunded. On the effective date you complete one payment for the new plan; without it the workspace becomes read-only.",
          ] },
        ],
        faq: [
          { q: "Does upgrading change my data?", a: "No. Upgrades only change limits and feature switches. Invoices, rules and history stay untouched." },
          { q: "What if the upgrade payment fails?", a: "You keep the tier you already paid for. The new tier opens only after the provider confirms the payment." },
        ],
      },
      {
        slug: "subscription-changes",
        title: "Changing your subscription",
        summary: "When a change takes effect, what it costs, and how to undo it.",
        minutes: 5,
        figure: "billing",
        intro: "Billing keeps four things apart: what you paid for, what you can use right now, what is scheduled for later, and what has already happened. This page explains each of them and where to look.",
        prerequisites: [
          "An active paid subscription",
          "A recent sign-in confirmation, because changing a plan needs one",
        ],
        sections: [
          { heading: "Read your current subscription", steps: [
            { title: "Open Billing", detail: "The first card shows the tier, the cycle, the period end and the next charge date." },
            { title: "Check the access source", detail: "Trial, paid subscription, contract or administrator. It tells you why a feature is open or locked." },
            { title: "Look at usage and limits", detail: "Invoice volume against your cap, plus how many Stripe accounts, domains, mailboxes and reply-to addresses you hold." },
          ] },
          { heading: "Upgrade inside the same cycle", steps: [
            { title: "Choose the tier and cycle", detail: "The six self-serve combinations are listed on Billing." },
            { title: "Confirm the estimate", detail: "Unused time from the old tier is credited and the new tier is charged for the remaining days. Tax is added by the billing provider." },
            { title: "Wait for the confirmation", detail: "The tier opens when the payment is confirmed, and the period end does not move." },
          ] },
          { heading: "Schedule a downgrade or a cycle change", steps: [
            { title: "Pick the target", detail: "The button reads either Schedule for the period end or Change billing cycle." },
            { title: "Choose the resources to keep", detail: "Anything over the new limit is listed. Tick what stays active; the rest are locked when the change takes effect. Nothing is deleted." },
            { title: "Read the date and the price", detail: "The banner shows the effective date and the price you pay from that date." },
            { title: "Cancel it if you change your mind", detail: "Use Cancel this change on the banner. The previous product is restored and nothing is charged." },
          ] },
          { heading: "The sending allowance", paragraphs: [
            "The email allowance runs on UTC calendar months and never resets because you changed tier, cycle, sending domain or Stripe account. An upgrade mid-month adds the extra room in proportion to the days left in the month, so an upgrade on the last day adds one day, not a full month. A downgrade lowers the allowance from the day it takes effect.",
          ] },
          { heading: "Ask for a refund", steps: [
            { title: "Check the refund window", detail: "The first quarterly or annual payment can be refunded in full within 30 days. That right is used once per account and upgrades do not reset it." },
            { title: "Send the request", detail: "The Request a refund button records the request and opens the billing provider's customer portal, where the refund is processed." },
            { title: "Watch the result", detail: "Once the refund is confirmed, the paid period ends there and the workspace returns to read-only. Billing history keeps the record." },
          ] },
        ],
        faq: [
          { q: "Can I switch back right after a downgrade?", a: "A scheduled change can be cancelled any time before it takes effect. An upgrade already applied is a normal paid upgrade and is not refunded." },
          { q: "What happens to my data when a downgrade locks a resource?", a: "Nothing is deleted. Locked resources stay visible and readable, they just stop sending or syncing until you upgrade again." },
          { q: "Why does an upgrade not restart my billing period?", a: "Because you already paid for the period. The upgrade only charges the difference for the days that are left." },
        ],
      },
    ],
  },
  zh: {
    id: "billing-data",
    title: "账单与数据",
    description: "读懂工作台、导出发票、理解额度与套餐变化。",
    items: [
      {
        slug: "reading-dashboard",
        title: "读懂工作台",
        summary: "Overview 每个区域分别回答什么问题。",
        minutes: 4,
        figure: "overview",
        intro: "Overview 是每天第一个打开的页面：多少钱卡住了、严重到什么程度、今天要处理什么。",
        sections: [
          { heading: "四个核心区域", paragraphs: [
            "待回款总额与账龄分布（0-30 / 31-60 / 61+ 天）——有多少钱在逾期。",
            "失败四分类计数——发票为什么失败。",
            "历史推断卡片按付款前 14 天内是否观察到 Oweline 跟进显示已付款记录。",
            "待审批数量——今天有多少件事等我决定。",
          ] },
          { heading: "数据何时更新", paragraphs: [
            "配置了 Webhook 签名密钥后，失败付款几分钟内到达；否则按定期对账刷新。点 Overview 上的 Sync now 立即拉取一次。",
          ] },
        ],
        faq: [
          { q: "数字和 Stripe 后台对不上？", a: "先看上次同步时间。Oweline 聚合的是 Stripe 数据的只读副本，不会修改 Stripe 里的任何内容。" },
        ],
      },
      {
        slug: "invoices-export",
        title: "发票页与 CSV 导出",
        summary: "筛选逾期发票，把当前视图下载成 CSV。",
        minutes: 3,
        figure: "invoices",
        intro: "Invoices 页列出组织同步到的全部发票，可按状态筛选。",
        sections: [
          { heading: "找到目标发票", steps: [
            { title: "打开 Invoices", detail: "用状态筛选（逾期 / 已付 / 争议）缩小范围。" },
            { title: "读一行", detail: "客户、金额、到期日和当前状态；点开行查看详情。" },
          ] },
          { heading: "导出 CSV", steps: [
            { title: "点击 Export CSV", detail: "浏览器下载当前筛选结果。" },
            { title: "用表格软件打开", detail: "纯 CSV 文件，直接做二次分析。" },
          ] },
        ],
        faq: [
          { q: "为什么看不到某张发票？", a: "它必须属于本组织连接的 Stripe 账户，且同步已完成。点 Sync now 后再查。" },
        ],
      },
      {
        slug: "quota-grace",
        title: "配额与 14 天宽限",
        summary: "80% 预警，超限后 14 天内全功能可用。",
        minutes: 4,
        figure: "quota",
        intro: "额度按组织连接的全部 Stripe 账户的月度开票总额计算。上限：Starter $40k、Growth $200k、Scale 按合同。",
        sections: [
          { heading: "三个阶段", paragraphs: [
            "80% 以下正常运行；达到 80% 后界面出现预警，并通过邮件/Telegram 通知。",
            "超过 100% 后进入 14 天宽限期，页面显示倒计时，所有功能保持可用。",
            "宽限结束后：在途邮件继续发完；新的超量发票不再生成催收事件；新建规则与导入暂停。被搁置的发票在 Overview 和 Billing 页逐条列出。",
          ] },
          { heading: "恢复", paragraphs: [
            "升级付款成功后系统自动清除搁置标记，下一轮周期会补生成事件，不需要手动重跑。",
          ] },
        ],
        faq: [
          { q: "宽限期会突然断发吗？", a: "不会。在途邮件不受影响，只有新的超量发票停止生成事件。" },
        ],
      },
      {
        slug: "plans-upgrade",
        title: "套餐对比与升级",
        summary: "在 Billing 页比较三档，在额度吃紧前升级。",
        minutes: 4,
        figure: "billing",
        intro: "Billing 页按当前计费周期展示三档价格。有效试用期使用 Growth 同等权益。Growth 相对 Starter 的核心差异：条件分段、更多 Stripe 账户、Slack、报告导出和更高额度。",
        sections: [
          { heading: "同周期内升级", steps: [
            { title: "选择档位与周期", detail: "Billing 页，月付 / 季付 / 年付。" },
            { title: "看清估算金额", detail: "弹窗会列出旧档未用的抵扣、新档在剩余天数上的费用，以及合计金额。" },
            { title: "完成付款", detail: "付款确认后新套餐才开放，当前周期的结束日保持不变。" },
            { title: "确认解锁", detail: "Rules 页的条件编辑器和 Settings 的新连接位立即放开。" },
          ] },
          { heading: "锁定功能仍然可见", paragraphs: [
            "所有订阅功能都会在原有页面持续展示。当前套餐不包含时，卡片会说明所需套餐并打开升级提示；真正写入前，服务端仍会执行同一权益校验。",
          ] },
          { heading: "降级与周期变更", paragraphs: [
            "降级与计费周期变更都在你已付费的周期结束时生效。今天不扣款也不退款。到期当天完成一次新套餐付款即可继续使用，未付款则转为只读。",
          ] },
        ],
        faq: [
          { q: "升级会影响数据吗？", a: "不会。升级只改变额度与功能开关，发票、规则与历史原样保留。" },
          { q: "升级付款失败会怎样？", a: "继续保留你已付费的套餐。新套餐只有在服务商确认付款之后才开放。" },
        ],
      },
      {
        slug: "subscription-changes",
        title: "更改你的订阅",
        summary: "变更何时生效、要花多少钱，以及如何撤销。",
        minutes: 5,
        figure: "billing",
        intro: "Billing 把四件事分开记录：你付过什么、现在能用什么、已经预约了什么、过去发生过什么。本篇逐条说明它们分别在哪里查看。",
        prerequisites: [
          "一个有效的付费订阅",
          "一次近期的登录确认，因为更改套餐需要它",
        ],
        sections: [
          { heading: "查看当前订阅", steps: [
            { title: "打开 Billing", detail: "第一张卡片显示档位、周期、周期结束日与下次扣款日。" },
            { title: "确认权益来源", detail: "试用、付费订阅、合同或管理员，它解释了某个功能为什么可用或被锁。" },
            { title: "查看用量与上限", detail: "月均开票额与上限的对比，以及你持有的 Stripe 账户、域名、邮箱连接与 Reply-To 数量。" },
          ] },
          { heading: "同周期内升级", steps: [
            { title: "选择档位与周期", detail: "Billing 页列出六种自助组合。" },
            { title: "确认估算金额", detail: "旧档未用时间抵扣，新档按剩余天数计价，税费由计费服务商另计。" },
            { title: "等待付款确认", detail: "付款确认后新套餐开放，周期结束日不会移动。" },
          ] },
          { heading: "预约降级或周期变更", steps: [
            { title: "选择目标", detail: "按钮会写明是「安排在周期结束时生效」还是「更改计费周期」。" },
            { title: "选择要保留的资源", detail: "超出新上限的资源会逐项列出，勾选要继续保留的，其余在生效时被锁定。数据不会删除。" },
            { title: "确认日期与价格", detail: "横幅会显示生效日期，以及从该日期起要支付的价格。" },
            { title: "改变主意就撤销", detail: "点击横幅上的「撤销这次变更」，旧商品会被恢复，且不会产生扣款。" },
          ] },
          { heading: "邮件投递额度", paragraphs: [
            "邮件额度按 UTC 自然月计算，不会因为换套餐、换周期、换发件域名或换 Stripe 账户而清零。月中升级时新增的额度按本月剩余天数分摊，所以在最后一天升级只增加一天的额度，而不是整月。降档则从生效当天起按更低的上限执行。",
          ] },
          { heading: "申请退款", steps: [
            { title: "确认退款窗口", detail: "账号的首笔季度或年度付款在 30 天内可全额退款。该权利每个账号仅一次，升级不会重置。" },
            { title: "提交申请", detail: "「申请退款」按钮会记录这次申请，并打开计费服务商的客户门户，退款由其执行。" },
            { title: "等待结果", detail: "退款确认后，已付费周期在退款处结束，工作区回到只读状态。账单凭据里会留下记录。" },
          ] },
        ],
        faq: [
          { q: "刚降级可以马上换回来吗？", a: "预约中的变更在生效前随时可以撤销。已经付款完成的升级属于正常升级，不予退款。" },
          { q: "降级锁定资源后数据会怎样？", a: "不会删除。锁定的资源仍然可见、可读，只是不再发送或同步，直到你再次升级。" },
          { q: "为什么升级不会重开计费周期？", a: "因为这个周期你已经付过钱了。升级只补剩余天数对应的差价。" },
        ],
      },
    ],
  },
};
