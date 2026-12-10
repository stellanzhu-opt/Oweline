import type { Lang } from "@/i18n";
import type { DocGroup } from "./types";

export const dunningRules: Record<Lang, DocGroup> = {
  en: {
    id: "dunning-rules",
    title: "Dunning rules",
    description: "Configure cadence, conditions, pre-due reminders and auto-send for each failure category.",
    items: [
      {
        slug: "cadence-basics",
        title: "Cadence and default templates",
        summary: "The Day 0 / 7 / 14 / 30 sequence, per-category limits and how to add a rule.",
        minutes: 4,
        figure: "rules",
        intro: "Rules decide when a follow-up fires and how it sounds. Every failure category has its own rule set, and each enabled rule is one stop in that category's sequence.",
        prerequisites: ["A connected Stripe account", "Access to the Rules page"],
        sections: [
          { heading: "Read the default sequence", steps: [
            { title: "Open Rules in the sidebar", detail: "Four category tabs are shown: soft decline, expired card, hard decline and invoice unpaid." },
            { title: "Check the Day numbers", detail: "Each row shows the offset: Day 0 fires the moment a failure is detected, Day 7 fourteen and thirty follow later." },
            { title: "Open a row to edit", detail: "Change the subject, body, tone and recipients. Save applies immediately to future events, not to events already queued." },
          ] },
          { heading: "Add a rule", steps: [
            { title: "Pick a category tab", detail: "Rules never mix between categories." },
            { title: "Click Add rule", detail: "Choose an offset day not already used in this category. One rule per offset day per category is the hard limit." },
            { title: "Keep 8 or fewer enabled", detail: "Each category allows at most 8 enabled rules at once. Disabling a rule removes it from the count without deleting it." },
          ] },
          { heading: "Retire a rule safely", paragraphs: [
            "Disable it instead of deleting. Disabled rules keep their copy for reference and can be re-enabled later. If you downgrade plans and the enabled count exceeds the limit, the rules with the largest offsets are disabled first and listed on the rules page.",
          ] },
        ],
        faq: [
          { q: "Can two rules fire on the same day?", a: "Not in one category. Use a different offset day, or use conditions (Growth) on a separate day." },
        ],
      },
      {
        slug: "conditions",
        title: "Conditions (Growth and above)",
        summary: "Target rules by amount, customer age and metadata.",
        minutes: 4,
        figure: "conditions",
        intro: "Conditions narrow a rule to a slice of invoices. A rule with conditions only fires for failures that match every condition you set; a rule without conditions always fires.",
        prerequisites: ["A Growth or Scale subscription", "Access to the Rules page"],
        sections: [
          { heading: "Set the conditions", steps: [
            { title: "Open a rule and find Conditions", detail: "Starter accounts see the complete locked panel. Select View upgrade options to compare the Growth requirement." },
            { title: "Amount range", detail: "Set a minimum, a maximum or both. Amounts compare in USD; boundary values are included." },
            { title: "Customer scope", detail: "Choose new customers (no earlier invoice in your workspace) or existing customers. Leave on any to cover both." },
            { title: "Metadata match", detail: "Enter a Stripe customer metadata key and the exact value it must hold. The key and value must both match." },
          ] },
          { heading: "How matching works", paragraphs: [
            "A failure matches only when every condition passes. Metadata comes from the customer record in Stripe and syncs on each reconciliation, so changes in Stripe appear after the next sync.",
            "One rule per offset day still applies. To give large invoices a different rhythm from small ones, put them on different days with different conditions.",
          ] },
        ],
        faq: [
          { q: "A rule with conditions never fires", a: "Check that the failure matches every condition, and that the metadata value matches exactly after the latest sync." },
        ],
      },
      {
        slug: "pre-due",
        title: "Pre-due reminders",
        summary: "Send a heads-up before an unpaid invoice reaches its due date.",
        minutes: 3,
        figure: "rules",
        intro: "Pre-due reminders are rules that fire before an invoice is due instead of after a payment fails. They target invoices that are still unpaid and not yet overdue.",
        prerequisites: ["Access to the Rules page"],
        sections: [
          { heading: "Add the default pair", steps: [
            { title: "Open Rules > Invoice unpaid", detail: "Click Add default pre-due reminders." },
            { title: "Confirm", detail: "This creates two rules: one 7 days before the due date and one 3 days before. Existing rules are not modified, and clicking twice does not duplicate them." },
          ] },
          { heading: "Create one manually", steps: [
            { title: "Set Trigger to Before due date", detail: "The offset field switches to days-early mode." },
            { title: "Enter the number of days early", detail: "1 to 180. The reminder fires when the invoice enters that window and never after the due date has passed." },
          ] },
          { heading: "Approval applies here too", paragraphs: [
            "Pre-due reminders default to requiring approval, like every other rule. Turn on auto-send for the invoice-unpaid category only after the evidence threshold is met - see Auto-send authorization.",
          ] },
        ],
        faq: [
          { q: "An invoice became overdue - does the pre-due reminder still send?", a: "No. Once the due date passes, pre-due reminders are skipped permanently for that invoice and the regular overdue sequence takes over." },
        ],
      },
      {
        slug: "auto-send",
        title: "Auto-send authorization",
        summary: "Hand one category to the engine with a scoped, revocable authorization.",
        minutes: 5,
        figure: "autosend",
        intro: "Auto-send is not a global switch. Each failure category is delegated separately, only after it has proven itself, and the exact scope you approved is recorded as a snapshot.",
        prerequisites: [
          "5 approved sends and at least 1 payment with a follow-up observed in the prior 14 days in that category",
          "An active, tested sender identity with the current identity revision",
          "A verified Reply-To address and configured brand name",
          "Provider policy approval for the selected transport and no billing or compliance hold",
          "A recent sensitive-operation confirmation",
        ],
        sections: [
          { heading: "Enable auto-send", steps: [
            { title: "Open Rules and pick the category", detail: "The switch button appears only when the evidence threshold and sending identity requirements are met." },
            { title: "Review the snapshot", detail: "The dialog shows the exact steps, tones, conditions, recipient policy and templates that will run unattended." },
            { title: "Tick both confirmations and click Authorize and enable", detail: "The first box is your standing instruction; the second acknowledges that these emails reach customers without per-send approval." },
          ] },
          { heading: "What invalidates an authorization", paragraphs: [
            "Widening the scope - adding steps, moving an offset earlier, hardening the tone, editing a template body, changing the sending identity or raising the recipient cap - suspends the authorization immediately. Queued events fall back to approval. Narrowing the scope keeps it active.",
            "Suspending auto-send from the rules page or a compliance hold also pauses it. Resuming after a compliance hold requires re-confirming the dialog.",
          ] },
          { heading: "Audit and revoke", steps: [
            { title: "Open Settings > Automation", detail: "The authorization history lists every snapshot with its status: active, suspended, revoked or superseded." },
            { title: "Click Pause or Revoke", detail: "Pause stops unattended sending for that category without deleting the record; revoke ends the authorization for good." },
            { title: "Export the history", detail: "Download the full authorization log for your own records." },
          ] },
        ],
        faq: [
          { q: "Why did auto-send turn itself off?", a: "A rule in that category was expanded beyond the approved snapshot, or a compliance hold triggered. The event went back to your approval queue; re-authorize when the rules are final." },
        ],
      },
    ],
  },
  zh: {
    id: "dunning-rules",
    title: "催收规则",
    description: "为每一类失败配置节奏、条件、到期前提醒与自动发送。",
    items: [
      {
        slug: "cadence-basics",
        title: "节奏与默认模板",
        summary: "Day 0 / 7 / 14 / 30 序列、每类上限与如何新增规则。",
        minutes: 4,
        figure: "rules",
        intro: "规则决定跟进何时触发、以什么语气发送。每类失败有独立的规则集，每条启用的规则就是这条序列中的一站。",
        prerequisites: ["已连接 Stripe 账户", "可以访问规则页"],
        sections: [
          { heading: "读懂默认序列", steps: [
            { title: "打开左侧 Rules", detail: "页面显示四个类别标签：软拒付、卡片过期、硬拒付、发票未付。" },
            { title: "查看 Day 数字", detail: "每行显示偏移天数：Day 0 在检测到失败时立即触发，Day 7、14、30 依次跟进。" },
            { title: "点击行进入编辑", detail: "修改主题、正文、语气和收件人。保存只影响之后生成的事件，不改变已排队的事件。" },
          ] },
          { heading: "新增规则", steps: [
            { title: "选择类别标签", detail: "规则不会跨类别混用。" },
            { title: "点击 Add rule", detail: "选择该类别尚未占用的偏移天数。同一类别同一天只允许一条规则。" },
            { title: "启用不超过 8 条", detail: "每类同时最多启用 8 条规则。停用规则会移出计数但不会删除。" },
          ] },
          { heading: "安全下线一条规则", paragraphs: [
            "用停用而不是删除。停用的规则保留文案，随时可以重新启用。降档后启用数超过上限时，偏移最大的规则会先被停用，并在规则页列出。",
          ] },
        ],
        faq: [
          { q: "同一天能触发两条规则吗？", a: "同一类别内不能。换个偏移天数，或者用条件分段（Growth）配合不同天数实现分组节奏。" },
        ],
      },
      {
        slug: "conditions",
        title: "条件分段（Growth 及以上）",
        summary: "按金额、客户新旧和 metadata 圈定规则作用范围。",
        minutes: 4,
        figure: "conditions",
        intro: "条件把一条规则收窄到一部分发票。带条件的规则只对同时满足所有条件的失败生效；不带条件的规则始终生效。",
        prerequisites: ["Growth 或 Scale 订阅", "可以访问规则页"],
        sections: [
          { heading: "设置条件", steps: [
            { title: "打开规则找到 Conditions", detail: "Starter 会看到完整但锁定的面板；点击“查看解锁条件”即可比较 Growth 权益。" },
            { title: "金额范围", detail: "设置下限、上限或两者。金额按 USD 比较，边界值包含在内。" },
            { title: "客户范围", detail: "选择新客户（在你的工作区没有更早发票）或老客户。保持 any 则两者都覆盖。" },
            { title: "Metadata 匹配", detail: "填写 Stripe 客户 metadata 的键和必须完全相等的值。键和值需同时命中。" },
          ] },
          { heading: "匹配机制", paragraphs: [
            "只有全部条件通过时失败才匹配。metadata 来自 Stripe 的客户记录，随每次对账同步，Stripe 里的修改在下一次同步后生效。",
            "同类别同一天一条规则的上限仍然适用。想让大额发票和小额发票节奏不同，用不同天数加不同条件实现。",
          ] },
        ],
        faq: [
          { q: "带条件的规则一直不触发？", a: "确认失败同时满足全部条件，且 metadata 值在最近一次同步后与设置完全一致。" },
        ],
      },
      {
        slug: "pre-due",
        title: "到期前提醒",
        summary: "在未付发票到期前主动发一封预告邮件。",
        minutes: 3,
        figure: "rules",
        intro: "到期前提醒是在发票到期前触发的规则，而不是在付款失败之后。它的作用对象是尚未到期、尚未逾期的未付发票。",
        prerequisites: ["可以访问规则页"],
        sections: [
          { heading: "添加默认组合", steps: [
            { title: "打开 Rules > Invoice unpaid", detail: "点击 Add default pre-due reminders。" },
            { title: "确认添加", detail: "会创建两条规则：到期前 7 天和到期前 3 天。已有规则不受影响，重复点击不会重复创建。" },
          ] },
          { heading: "手动创建一条", steps: [
            { title: "把 Trigger 设为 Before due date", detail: "偏移输入框切换为「提前 N 天」模式。" },
            { title: "填写提前天数", detail: "1 到 180 天。提醒在发票进入该窗口时触发，到期日过后不再发送。" },
          ] },
          { heading: "审批同样适用", paragraphs: [
            "到期前提醒默认需要审批，和其他规则一致。达到证据门槛前，不要为发票未付类别开启自动发送——见「自动发送授权」。",
          ] },
        ],
        faq: [
          { q: "发票已经逾期，到期前提醒还会发吗？", a: "不会。到期日一过，这条发票的到期前提醒永久跳过，由常规逾期序列接管。" },
        ],
      },
      {
        slug: "auto-send",
        title: "自动发送授权",
        summary: "为单个类别开启带范围快照、可随时撤销的自动发送。",
        minutes: 5,
        figure: "autosend",
        intro: "自动发送不是全局开关。每个失败类别单独授权，且只在积累足够证据后开放，你批准的确切范围会以快照形式记录在案。",
        prerequisites: [
          "该类别已有 5 次已审批发送，且至少 1 笔回款前 14 天内观察到 Oweline 跟进（历史推断）",
          "已激活、已通过测试且 identity revision 当前有效的发件身份",
          "已验证的 Reply-To 地址和已配置的品牌名",
          "所选发送通道的服务商政策已获批，且不存在账单或合规暂停",
          "近期完成过敏感操作确认",
        ],
        sections: [
          { heading: "开启自动发送", steps: [
            { title: "打开 Rules 并选择类别", detail: "只有同时满足证据门槛和发件身份要求时，切换按钮才会出现。" },
            { title: "审阅快照", detail: "对话框列出无人值守时将执行的步骤、语气、条件、收件人策略和模板。" },
            { title: "勾选两项确认并点击 Authorize and enable", detail: "第一项是持续指示；第二项确认这些邮件将不再逐封审批。" },
          ] },
          { heading: "什么会让授权失效", paragraphs: [
            "扩大范围——加步骤、把偏移提前、语气加重、修改模板正文、更换发件身份或提高收件人上限——会立即暂停授权，排队事件退回审批。缩小范围不影响授权。",
            "在规则页暂停或触发合规暂停同样会停用。合规暂停后恢复需要重新走一遍确认对话框。",
          ] },
          { heading: "审计与撤销", steps: [
            { title: "打开 Settings > Automation", detail: "授权历史列出每份快照及状态：active、suspended、revoked 或 superseded。" },
            { title: "点击 Pause 或 Revoke", detail: "Pause 停止该类别的自动发送但保留记录；Revoke 永久终止授权。" },
            { title: "导出历史", detail: "下载完整授权记录留档。" },
          ] },
        ],
        faq: [
          { q: "自动发送为什么自己停了？", a: "该类别的规则被扩展到超出已批准快照，或触发了合规暂停。事件退回了审批队列；规则定稿后重新授权即可。" },
        ],
      },
    ],
  },
};
