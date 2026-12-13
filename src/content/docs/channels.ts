import type { Lang } from "@/i18n";
import type { DocGroup } from "./types";

export const channels: Record<Lang, DocGroup> = {
  en: {
    id: "channels",
    title: "Channels and notifications",
    description: "Email identity, Telegram, Slack and the weekly digest.",
    items: [
      {
        slug: "email-identity",
        title: "Email sending identity",
        summary: "Choose the platform sender, a custom domain, Gmail, Microsoft or an invite-only SMTP mailbox.",
        minutes: 3,
        figure: "channels",
        intro: "The From address is what customers see; Reply-To is where replies arrive. Configure Reply-To and send a test before enabling customer mail.",
        prerequisites: ["Access to Settings > Email & sending"],
        sections: [
          { heading: "Choose a sending path", paragraphs: [
            "Use a custom domain when you want a From address such as billing@mail.example.com. This needs DNS access only and is recommended for consistent deliverability.",
            "Connect the primary Gmail or Microsoft mailbox when the From address must be that mailbox. Gmail requests gmail.send; Microsoft requests delegated Mail.Send and the minimum User.Read scope. Oweline does not read either inbox.",
            "Invite-only SMTP is for selected Growth and Scale workspaces. It uses a provider-generated auth code or app password, not the mailbox login password. That code may grant broader mailbox access, so use it only after reviewing the provider warning.",
            "Starter uses only the platform From and the verified login email as Reply-To. Growth includes 1 custom domain, 1 connected mailbox and 3 verified Reply-To addresses. Scale includes 3, 3 and 10. A trial uses Growth allowances. BYO-ESP is contract-only for Scale and is not activated by default.",
          ] },
          { heading: "Set up a custom domain", steps: [
            { title: "Add the domain", detail: "Enter a domain or subdomain in Settings > Email & sending. Do not enter a URL or email address." },
            { title: "Add DNS records", detail: "Copy the ownership TXT plus the SPF and DKIM records returned by Oweline. Keep your existing root MX records." },
            { title: "Verify and set default", detail: "Check the domain status, choose the From display name and local-part, then select Set default." },
          ] },
          { heading: "Connect Gmail or Microsoft", steps: [
            { title: "Start the provider authorization", detail: "Choose Connect Gmail or Connect Microsoft and sign in to the primary mailbox you want to send from." },
            { title: "Test the exact identity", detail: "Use Test send. The mailbox becomes active for customer mail only after the provider accepts the test." },
            { title: "Make it the default", detail: "After the test passes, choose Make default. If Reply-To still says Action required, verify an address below first." },
          ] },
          { heading: "Use the SMTP pilot", steps: [
            { title: "Enable SMTP at the provider", detail: "QQ and 163 require an authorization code. Tencent and Aliyun administrators must allow secure SMTP login. Yahoo and iCloud require an app-specific password after two-factor authentication." },
            { title: "Enter only the mailbox and auth code", detail: "Choose the provider preset, enter the full mailbox address and its auth code. Do not enter SMTP hosts, ports or the web login password." },
            { title: "Test before defaulting", detail: "Send the test to your current login email, review the result in Outbox, then choose Make default." },
          ] },
          { heading: "Verify Reply-To", steps: [
            { title: "Request a code", detail: "Add a Reply-To address below the sender section. Oweline sends a six-digit code to that mailbox." },
            { title: "Confirm the code", detail: "Enter the code in Settings, then choose Make default if this should be the organization reply address." },
          ] },
          { heading: "What every email includes", paragraphs: [
            "Every message carries your brand footer, a working Reply-To and a one-click unsubscribe. Unsubscribes feed the suppression list automatically - this is required, not optional.",
          ] },
        ],
        faq: [
          { q: "Can I send from my own domain?", a: "Yes on Growth and Scale. Custom domains need DNS configuration, not a mailbox password or SMTP auth code." },
          { q: "Why is the test button still visible after connecting a mailbox?", a: "A new mailbox must pass a live provider-accepted test before customer mail can use it. Gmail, Microsoft and SMTP all follow the same rule, and a local mock test never grants production eligibility." },
          { q: "Which credentials does Oweline ask for?", a: "A custom domain needs public DNS records only. Gmail and Microsoft use their own OAuth consent screens. Invite-only SMTP asks for the provider's SMTP auth code, never the web login password. Oweline never asks for a user's Resend API key in the managed-domain flow." },
        ],
      },
      {
        slug: "telegram-slack",
        title: "Telegram and Slack",
        summary: "Route approval nudges and recovery alerts to the channel your team watches.",
        minutes: 4,
        figure: "channels",
        intro: "Internal notifications never go to customers. They summarize what needs your attention: pending approvals, recoveries and quota warnings.",
        prerequisites: ["Access to Settings > Notifications", "Slack incoming-webhook (Growth and above)"],
        sections: [
          { heading: "Connect Telegram", steps: [
            { title: "Create a bot with BotFather", detail: "Copy the bot token." },
            { title: "Open Settings > Notifications", detail: "Paste the token and your chat ID, then send a test message." },
          ] },
          { heading: "Connect Slack (Growth and above)", steps: [
            { title: "Create an incoming webhook in Slack", detail: "The URL must start with https://hooks.slack.com/ - other hosts are rejected." },
            { title: "Paste the URL and test", detail: "A confirmation appears in the channel within seconds." },
          ] },
          { heading: "What gets routed", paragraphs: [
            "Email and Telegram are available on all plans. Slack is a Growth capability. The weekly digest summary also uses these channels - see Weekly digest.",
          ] },
        ],
        faq: [
          { q: "Slack URL was rejected", a: "Only official incoming-webhook URLs (https://hooks.slack.com/...) are accepted. Do not paste a bot token or a relay URL." },
        ],
      },
      {
        slug: "weekly-digest",
        title: "Weekly digest",
        summary: "A seven-day recovery snapshot delivered to the owner and your chat channels.",
        minutes: 3,
        figure: "channels",
        intro: "The weekly digest shows overdue balances by aging bucket, pending approvals and operating alerts. In enabled workspaces it also shows itemized payment totals by currency for the last seven completed UTC days, with coverage gaps labeled.",
        prerequisites: ["Access to Settings"],
        sections: [
          { heading: "Control delivery", steps: [
            { title: "Open Settings and find Weekly digest", detail: "On by default for every organization." },
            { title: "Toggle it off or on", detail: "The digest goes to the organization owner email; a three-line summary also goes to configured Telegram or Slack channels." },
            { title: "Open the report preview", detail: "The weekly health report preview does not send a message. Send now requests a delivery when business sending is enabled." },
          ] },
          { heading: "When it sends", paragraphs: [
            "The digest targets once per rolling 7 days. If a scheduled attempt fails, it retries on the next cycle - you will not lose the week, it just arrives late.",
          ] },
        ],
        faq: [
          { q: "The digest arrived twice", a: "It should not. If it does, note the timestamps and report it - the sender holds a lock per window to prevent duplicates." },
        ],
      },
    ],
  },
  zh: {
    id: "channels",
    title: "通道与通知",
    description: "邮件发信身份、Telegram、Slack 与每周摘要。",
    items: [
      {
        slug: "email-identity",
        title: "邮件发信身份",
        summary: "选择平台身份、自定义域名、Gmail、Microsoft 或邀请制 SMTP 邮箱。",
        minutes: 3,
        figure: "channels",
        intro: "From 是客户看到的发件地址；Reply-To 是客户回复后进入的邮箱。启用客户邮件前，先配置 Reply-To 并完成测试发送。",
        prerequisites: ["可以访问 Settings > 邮件与发件身份"],
        sections: [
          { heading: "选择一种发送方式", paragraphs: [
            "需要从 billing@mail.example.com 这类地址发送时，使用自定义域名。它只需要 DNS 权限，推荐用于稳定的长期发信。",
            "需要 From 必须是某个 Gmail 或 Microsoft 主邮箱时，连接该邮箱。Gmail 申请 gmail.send；Microsoft 申请委托的 Mail.Send 和最小化的 User.Read。Oweline 不读取这两类邮箱的收件箱。",
            "邀请制 SMTP 只对部分 Growth 和 Scale 工作区开放。它使用服务商生成的授权码或应用专用密码，不索取网页登录密码。该授权码可能拥有超出“仅发送”的邮箱权限，请先阅读服务商提示。",
            "Starter 只能使用平台 From，并将已验证登录邮箱作为 Reply-To。Growth 包含 1 个自定义域名、1 个邮箱连接和 3 个已验证 Reply-To；Scale 分别为 3、3、10；Trial 按 Growth 权益。BYO-ESP 仅面向签署合同的 Scale 客户，当前不默认开放。",
          ] },
          { heading: "配置自定义域名", steps: [
            { title: "添加域名", detail: "在 Settings > 邮件与发件身份 输入域名或子域名。不要填写网址或邮箱地址。" },
            { title: "添加 DNS 记录", detail: "复制 Oweline 返回的 ownership TXT、SPF 和 DKIM 记录到 DNS 服务商。不要覆盖现有根域 MX。" },
            { title: "验证并设为默认", detail: "检查域名状态，填写发件显示名和地址前缀，再点击设为默认。" },
          ] },
          { heading: "连接 Gmail 或 Microsoft", steps: [
            { title: "开始服务商授权", detail: "点击连接 Gmail 或连接 Microsoft，登录你希望用于发信的主邮箱。" },
            { title: "测试实际身份", detail: "点击测试发送。只有服务商接受测试后，该邮箱才会用于客户邮件。" },
            { title: "设为默认", detail: "测试通过后点击设为默认。若 Reply-To 仍显示需要处理，请先在下方完成回复邮箱验证。" },
          ] },
          { heading: "使用 SMTP 试点", steps: [
            { title: "先在服务商开启 SMTP", detail: "QQ 和 163 需生成授权码；腾讯企业邮和阿里企业邮需管理员允许安全 SMTP 登录；Yahoo 和 iCloud 需开启两步验证后生成应用专用密码。" },
            { title: "只填写邮箱和授权码", detail: "选择固定服务商预设，填写完整邮箱地址和授权码。不要填写 SMTP host、端口或网页登录密码。" },
            { title: "测试后再设默认", detail: "测试邮件只发送到你当前登录邮箱。到发件箱确认结果后再点击设为默认。" },
          ] },
          { heading: "验证 Reply-To", steps: [
            { title: "获取验证码", detail: "在发件身份下方添加 Reply-To 邮箱，Oweline 会向该邮箱发送 6 位验证码。" },
            { title: "确认验证码", detail: "在设置页输入验证码；若这是组织统一回复地址，再点击设为默认。" },
          ] },
          { heading: "每封邮件包含什么", paragraphs: [
            "每封邮件都带你的品牌页脚、可用的 Reply-To 和一键退订链接。退订自动进入抑制名单——这是强制项，不是可选项。",
          ] },
        ],
        faq: [
          { q: "能用我自己的域名发信吗？", a: "Growth 和 Scale 支持。自定义域名只需要配置 DNS，不需要邮箱密码或 SMTP 授权码。" },
          { q: "连接邮箱后为什么仍然显示测试按钮？", a: "新邮箱必须先通过一次真实、被服务商接受且记录到发件箱的测试，才能用于客户邮件。Gmail、Microsoft 和 SMTP 都遵循同一规则；本地 mock 测试不会授予生产资格。" },
          { q: "Oweline 会要求哪些凭据？", a: "自定义域名只需要公开 DNS 记录；Gmail 和 Microsoft 通过各自 OAuth 授权页；邀请制 SMTP 只填写服务商生成的 SMTP 授权码，不填写网页登录密码。托管域名流程不会索取用户自己的 Resend API Key。" },
        ],
      },
      {
        slug: "telegram-slack",
        title: "Telegram 与 Slack",
        summary: "把审批提醒和回款通知送到团队常看的频道。",
        minutes: 4,
        figure: "channels",
        intro: "内部通知永远不会发给客户。它们汇总需要你关注的事：待审批、回款和配额预警。",
        prerequisites: ["可以访问 Settings > Notifications", "Slack incoming-webhook（Growth 及以上）"],
        sections: [
          { heading: "接入 Telegram", steps: [
            { title: "用 BotFather 创建机器人", detail: "复制 bot token。" },
            { title: "打开 Settings > Notifications", detail: "粘贴 token 和 chat ID，发送测试消息确认。" },
          ] },
          { heading: "接入 Slack（Growth 及以上）", steps: [
            { title: "在 Slack 创建 incoming webhook", detail: "URL 必须以 https://hooks.slack.com/ 开头，其他地址会被拒绝。" },
            { title: "粘贴 URL 并测试", detail: "几秒内频道应收到确认消息。" },
          ] },
          { heading: "哪些通知会被路由", paragraphs: [
            "邮件和 Telegram 所有套餐可用；Slack 是 Growth 权益。每周摘要的三行提示同样走这些通道——见「每周摘要」。",
          ] },
        ],
        faq: [
          { q: "Slack URL 被拒绝了", a: "只接受官方 incoming-webhook 地址（https://hooks.slack.com/...）。不要粘贴 bot token 或中转地址。" },
        ],
      },
      {
        slug: "weekly-digest",
        title: "每周摘要",
        summary: "发送给所有者和聊天通道的七天回款快照。",
        minutes: 3,
        figure: "channels",
        intro: "每周摘要展示逾期账龄、待审批数量及运营提醒。启用逐笔台账的工作区还可查看最近七个完整 UTC 日按币种统计的付款额。覆盖缺口会单独标记。",
        prerequisites: ["可以访问 Settings"],
        sections: [
          { heading: "控制送达", steps: [
            { title: "打开 Settings 找到 Weekly digest", detail: "默认对所有组织开启。" },
            { title: "切换开关", detail: "完整报告发到组织所有者邮箱；三行摘要同时发到已配置的 Telegram 或 Slack。" },
            { title: "打开健康报告预览", detail: "预览不会发送消息。业务发送已启用时，手动发送按钮会请求投递。" },
          ] },
          { heading: "什么时候发", paragraphs: [
            "按滚动 7 天窗口每期一次。定时发送失败会在下个周期自动重试——不会丢掉那一周，只是晚到。",
          ] },
        ],
        faq: [
          { q: "摘要收到了两封？", a: "正常不应出现。如果发生，记录时间戳并反馈——发送端按窗口持锁防止重复。" },
        ],
      },
    ],
  },
};
