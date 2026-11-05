import type { Lang } from "@/i18n";
import type { DocGroup } from "./types";

export const accountSecurity: Record<Lang, DocGroup> = {
  en: {
    id: "account-security",
    title: "Account and security",
    description: "Sign-in methods, MFA, data isolation, webhooks and report sharing.",
    items: [
      {
        slug: "signup-login",
        title: "Sign-up and sign-in",
        summary: "Email code, Google and password - what each path does.",
        minutes: 4,
        figure: "signup",
        intro: "Three ways in, all ending at the same workspace. Pick whichever is convenient; switch between them any time from account settings.",
        prerequisites: ["A valid email address"],
        sections: [
          { heading: "Register with an email code", steps: [
            { title: "Open /signup and enter your email", detail: "Complete the bot check if shown." },
            { title: "Enter the 6-digit code", detail: "It arrives within a minute and stays valid for 10 minutes. Five wrong attempts invalidate it." },
            { title: "Set a password and workspace details", detail: "Pick a brand name and answer two onboarding questions. Confirm the terms checkbox and the workspace is created." },
          ] },
          { heading: "Register with Google", steps: [
            { title: "Click Continue with Google", detail: "We request only your name and a verified email - no drive, no contacts." },
            { title: "Complete the same onboarding form", detail: "Terms acceptance and workspace details are required exactly as in the email path. No password is needed; you can set one later." },
          ] },
          { heading: "Sign in later", steps: [
            { title: "Password", detail: "Email and password on /login." },
            { title: "Email code", detail: "Choose Email me a code - useful when the password escapes you." },
            { title: "Google", detail: "Continue with Google signs into the same account as long as the email matches what you registered with." },
          ] },
          { heading: "Set a password on a Google-only account", paragraphs: [
            "Open account settings, confirm the change with a sensitive-operation check and set a password. After that, all three sign-in methods work for the same account.",
          ] },
        ],
        faq: [
          { q: "Google says the account is not linked", a: "An account with the same email already exists and was created by another method. Sign in that way first, then link Google in security settings." },
          { q: "The code never arrived", a: "Check spam, wait 60 seconds and resend. Sending is rate-limited to protect the channel." },
        ],
      },
      {
        slug: "mfa-stepup",
        title: "MFA and sensitive-operation confirmation",
        summary: "Protect sign-in with TOTP and protect account changes with step-up.",
        minutes: 4,
        figure: "security",
        intro: "Two layers, different jobs. MFA guards entry into the account. Step-up guards changes made while already signed in.",
        prerequisites: ["An authenticator app (Aegis, 1Password, Google Authenticator or similar)"],
        sections: [
          { heading: "Enable TOTP MFA", steps: [
            { title: "Open Security settings", detail: "Click Enable MFA." },
            { title: "Scan the QR code", detail: "Your authenticator generates a rotating 6-digit code." },
            { title: "Confirm one code and save recovery codes", detail: "Recovery codes are shown once. Store them somewhere safe - they are the only fallback if the device is lost." },
          ] },
          { heading: "Step-up for sensitive actions", paragraphs: [
            "Changing the password, rotating the API key, disabling MFA or disconnecting Stripe all ask for a fresh confirmation - re-enter your password or a TOTP code. The confirmation lasts a short window, then expires.",
            "After a password reset or forced sign-out, all other sessions are revoked automatically.",
          ] },
        ],
        faq: [
          { q: "Lost the authenticator device", a: "Sign in with a recovery code, then re-enroll MFA from security settings." },
          { q: "Does Google sign-in bypass MFA?", a: "No. If MFA is enabled, Google sign-in also asks for the TOTP or a recovery code before entering the workspace." },
        ],
      },
      {
        slug: "data-isolation",
        title: "Data isolation, export and deletion",
        summary: "Your data is scoped to your organization and can leave it at any time.",
        minutes: 3,
        figure: "overview",
        intro: "Every invoice, rule and message belongs to your organization. No other workspace can see or query them - enforcement is on the server, not in the interface.",
        prerequisites: ["An active session"],
        sections: [
          { heading: "Export your data", steps: [
            { title: "Open account settings", detail: "Click Export data." },
            { title: "Confirm", detail: "A structured export of invoices, rules, events and messages is generated for download." },
          ] },
          { heading: "Delete the account", steps: [
            { title: "Open account settings > Danger zone", detail: "Deleting removes your account and organization data." },
            { title: "Confirm with step-up", detail: "The deletion runs after your confirmation window. This cannot be undone." },
          ] },
          { heading: "What cancellation does not do", paragraphs: [
            "Cancelling a subscription keeps data readable until the period ends. Termination for policy violations makes the workspace read-only with data retained. Deletion is a separate, explicit action - never automatic.",
          ] },
        ],
        faq: [
          { q: "Who can see my invoices inside Oweline?", a: "Only members of your own organization. Staff access is limited, logged and never exposes customer data beyond what support requires." },
        ],
      },
      {
        slug: "webhooks-reports",
        title: "Outbound webhooks and report sharing",
        summary: "Push events to your own systems and share recovery reports by link.",
        minutes: 4,
        figure: "webhooks",
        intro: "Both capabilities are Growth and above. Webhooks push four event types to any HTTPS endpoint you control; report links publish a read-only recovery report.",
        prerequisites: ["A Growth or Scale subscription", "An HTTPS endpoint you control (webhooks)"],
        sections: [
          { heading: "Add a webhook endpoint", steps: [
            { title: "Open Settings > Webhooks", detail: "Click Add endpoint and paste an HTTPS URL. Localhost and private addresses are rejected." },
            { title: "Pick events", detail: "Choose from invoice.paid, invoice.dispute_opened, dunning.paused and approval.created." },
            { title: "Copy the secret now", detail: "The signing secret is shown once at creation. Verify the X-Oweline-Signature header on your side." },
          ] },
          { heading: "Delivery behavior", paragraphs: [
            "Delivery is at-least-once with a 5-second timeout and up to three retries on failure. The endpoint list shows the latest status and error for each URL.",
          ] },
          { heading: "Share a report", steps: [
            { title: "Open the monthly report and click Share", detail: "A signed link is generated, valid for 30 days." },
            { title: "Send the link", detail: "Anyone with it sees the read-only report for that period. The page is not indexed by search engines." },
          ] },
        ],
        faq: [
          { q: "Where did the webhook secret go?", a: "It is shown only once for security. If lost, delete the endpoint and create a new one - deliveries resume with the new secret." },
        ],
      },
    ],
  },
  zh: {
    id: "account-security",
    title: "账户与安全",
    description: "登录方式、MFA、数据隔离、Webhook 与报告分享。",
    items: [
      {
        slug: "signup-login",
        title: "注册与登录",
        summary: "邮箱验证码、Google、密码——三种入口的完整说明。",
        minutes: 4,
        figure: "signup",
        intro: "三种入口，最终都进入同一个工作区。选最顺手的，之后随时可以在账户设置里切换。",
        prerequisites: ["一个有效邮箱"],
        sections: [
          { heading: "用邮箱验证码注册", steps: [
            { title: "打开 /signup 输入邮箱", detail: "如出现人机校验请先完成。" },
            { title: "输入 6 位验证码", detail: "一分钟内送达，10 分钟有效。错误 5 次即作废。" },
            { title: "设置密码和工作区信息", detail: "填写品牌名并回答两个引导问题，勾选条款后工作区创建完成。" },
          ] },
          { heading: "用 Google 注册", steps: [
            { title: "点击 Continue with Google", detail: "我们只请求你的姓名和已验证邮箱——不涉及网盘和联系人。" },
            { title: "完成同样的引导表单", detail: "条款确认和工作区信息与邮箱路径完全一致。无需设置密码，之后可以补设。" },
          ] },
          { heading: "之后的登录方式", steps: [
            { title: "密码", detail: "在 /login 用邮箱加密码。" },
            { title: "邮箱验证码", detail: "选择 Email me a code——忘记密码时最方便。" },
            { title: "Google", detail: "Continue with Google 登录同一账户，前提是邮箱与注册时一致。" },
          ] },
          { heading: "给纯 Google 账户补设密码", paragraphs: [
            "打开账户设置，通过敏感操作确认后设置密码。之后三种登录方式都可用于同一账户。",
          ] },
        ],
        faq: [
          { q: "Google 提示账户未关联", a: "同邮箱已有账户且由其他方式创建。先用原方式登录，再到安全设置里关联 Google。" },
          { q: "验证码一直没收到", a: "检查垃圾箱，等 60 秒后重发。发送有频率限制，这是对通道的保护。" },
        ],
      },
      {
        slug: "mfa-stepup",
        title: "MFA 与敏感操作确认",
        summary: "用 TOTP 保护登录入口，用 step-up 保护账户变更。",
        minutes: 4,
        figure: "security",
        intro: "两层防护各司其职。MFA 守住登录入口；step-up 守住已登录状态下的敏感变更。",
        prerequisites: ["一个验证器应用（Aegis、1Password、Google Authenticator 等）"],
        sections: [
          { heading: "开启 TOTP MFA", steps: [
            { title: "打开安全设置", detail: "点击 Enable MFA。" },
            { title: "扫描二维码", detail: "验证器会生成滚动的 6 位码。" },
            { title: "输入一次验证并保存恢复码", detail: "恢复码只显示一次。妥善保存——设备丢失时这是唯一的备用入口。" },
          ] },
          { heading: "敏感操作的 step-up", paragraphs: [
            "改密码、轮换 API 密钥、关闭 MFA、断开 Stripe 都要求再次确认——重新输入密码或 TOTP 码。确认有有效窗口，过期后需重新验证。",
            "密码重置或强制退出后，其他会话自动全部失效。",
          ] },
        ],
        faq: [
          { q: "验证器设备丢了", a: "用恢复码登录，然后在安全设置里重新绑定 MFA。" },
          { q: "Google 登录会绕过 MFA 吗？", a: "不会。启用 MFA 后，Google 登录同样要求 TOTP 或恢复码才能进入工作区。" },
        ],
      },
      {
        slug: "data-isolation",
        title: "数据隔离、导出与删除",
        summary: "数据只属于你的组织，并且随时可以带走。",
        minutes: 3,
        figure: "overview",
        intro: "每张发票、每条规则和每封邮件都属于你的组织。其他工作区看不到也无法查询——隔离在服务端强制执行，不依赖界面。",
        prerequisites: ["已登录"],
        sections: [
          { heading: "导出数据", steps: [
            { title: "打开账户设置", detail: "点击 Export data。" },
            { title: "确认", detail: "生成包含发票、规则、事件和邮件的结构化导出文件供下载。" },
          ] },
          { heading: "删除账户", steps: [
            { title: "打开账户设置 > 危险区", detail: "删除会移除你的账户和组织数据。" },
            { title: "通过 step-up 确认", detail: "删除在确认窗口内执行，不可撤销。" },
          ] },
          { heading: "取消订阅不会做什么", paragraphs: [
            "取消订阅后数据在当期结束前保持可读。因违规终止会让工作区转只读、数据保留。删除是独立且显式的操作——永远不会自动发生。",
          ] },
        ],
        faq: [
          { q: "组织里的发票谁能看到？", a: "只有你自己组织的成员。内部访问受限于岗位、全程留痕，除支持所需外不接触客户数据。" },
        ],
      },
      {
        slug: "webhooks-reports",
        title: "出站 Webhook 与报告分享",
        summary: "把事件推送到你自己的系统，用链接分享回款报告。",
        minutes: 4,
        figure: "webhooks",
        intro: "两项能力均为 Growth 及以上。Webhook 把 4 类事件推送到你控制的 HTTPS 端点；报告链接发布只读的回款报告。",
        prerequisites: ["Growth 或 Scale 订阅", "一个你控制的 HTTPS 端点（Webhook）"],
        sections: [
          { heading: "添加 Webhook 端点", steps: [
            { title: "打开 Settings > Webhooks", detail: "点击 Add endpoint 并粘贴 HTTPS 地址。本地与内网地址会被拒绝。" },
            { title: "选择事件", detail: "可选 invoice.paid、invoice.dispute_opened、dunning.paused 和 approval.created。" },
            { title: "立即复制 secret", detail: "签名密钥只在创建时显示一次。在你这端校验 X-Oweline-Signature 请求头。" },
          ] },
          { heading: "投递机制", paragraphs: [
            "至少一次投递，超时 5 秒，失败最多重试 3 次。端点列表显示每个 URL 的最新状态和错误。",
          ] },
          { heading: "分享报告", steps: [
            { title: "打开月度报告点击 Share", detail: "生成一个有效期 30 天的签名链接。" },
            { title: "发送链接", detail: "持有者看到的是该时段的只读报告，页面不被搜索引擎收录。" },
          ] },
        ],
        faq: [
          { q: "Webhook secret 找不到了？", a: "出于安全只显示一次。删掉端点重建一个即可，投递会用新 secret 继续。" },
        ],
      },
    ],
  },
};
