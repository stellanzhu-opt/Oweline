# Oweline 前端基线、实施与验收

## 版本和产品定位

生产和 GitHub `main` 的核对基线为 `b845624d41ab3a752fa5b2c1d9f0cf61e3fe889b`。公网健康接口返回 Web 和数据库正常。生产抓取仍显示旧的催收首屏、示例回款金额和固定连接用时宣传。本轮的设计源为用户上传的前端规格及原产品规格。目标访客为使用 Stripe Billing 或 Invoicing 的精简 B2B 软件团队。[生产首页](https://www.oweline.com/) · [健康检查](https://www.oweline.com/api/health) · [基线提交](https://github.com/stellanzhu-opt/Oweline/commit/b845624d41ab3a752fa5b2c1d9f0cf61e3fe889b)

| 参照 | 产品侧重 | 对 Oweline 的取舍 |
| --- | --- | --- |
| Stripe Smart Retries | 重试符合条件的失败支付 | 首页强调需要团队处理的剩余异常。 |
| Upflow | 面向 B2B 的应收运营和会计集成 | 聚焦 Stripe 上下文里的案件、承诺、争议及付款证据。 |
| Chaser | 更广泛的信用控制、应收流程和服务 | 首页以小团队的只读接入、下一步和人工审核为中心。 |

[Stripe Smart Retries](https://docs.stripe.com/billing/revenue-recovery/smart-retries) · [Upflow Stripe 集成](https://marketplace.stripe.com/apps/upflow) · [Chaser 应收服务](https://www.chaserhq.com/accounts-receivables-support)

## 已实施

| 范围 | 改动 |
| --- | --- |
| 首页 | 暖白和墨蓝为主，橙色用于主操作。保留现有字体栈和保存的主题偏好。首屏直接渲染可操作的应收队列，配合中英文定位、只读访问边界和注册入口。删除滚动式设计原则、增量回款计算和伪生产同步状态。 |
| 演示 | 使用四笔清楚标记的样例案件，演示付款认证、承诺、客户争议和外部付款核查。模拟动作仅更新演示状态。外部付款证据核实不会把 Stripe 发票展示为已付。 |
| 公开页面 | 导航提供独立的移动菜单和键盘支持。定价展示完整分期金额、套餐限制与通道条件，集成说明区分认证邮件、内部配置、用途审批和路线图。健康检查、帮助、Playbooks、法律入口与注册体验同步改进。 |
| 工作台 | 保留服务端组织灰度判断，测试环境验证符合条件的用户登录后直接到应收工作台。首页布局突出优先级、按币种的余额和下一步。移动端清单及全屏详情、筛选、审批、通知和账单界面可以独立操作。 |
| 财务显示 | 周报金额使用逐笔事实，概览移除遗留计数，发票金额和 CSV 使用适用币种的小数位。CSV 沿用权限、已有字段和 Step-up。 |
| 邮件安全 | Resend 商业应收客户提醒对托管与自带账户统一阻断。发送交接在锁内复核发票的 Stripe 投影版本。 |
| SEO | 增加应收管理、发票跟进、外部付款核对三个意图区分的专题页。公开页采用 self-canonical，私有页 noindex，站点地图仅列真实公开 URL。Cookie 语言不声明为独立语言 URL。 |
| 转化和隐私 | 首页动作与示例情景通过限速的固定事件记录，不携带客户或 Stripe 标识。匿名样例与真实组织事件区分。访问统计拒收带密钥的分享报告路径。 |

## 放行证据与未验证项

- 本地截图核对了桌面和 390px 首屏。Playwright 针对 360、375、390、430、768、1024、1440、1920px 检查首页是否横向溢出，并验证键盘菜单、样例标签和转账演示。
- 生产目标组织的 Workbench、Case、Task、外部付款、Copilot 资格仍需在现有生产运维入口逐项读取。不能从页面可达性推断生产组织白名单；本次没有写生产开关。
- 外部验收仍包括真实 Stripe Sandbox、Creem 测试交易、允许的发件通道、生产 Worker/备份恢复。公网收录、排名、现场 Core Web Vitals 和转化改善需要后续观测。

[SEO 取证与关键词](Oweline_Frontend_SEO_2026-12.md) · [最终验收矩阵](Oweline_Final_Release_Acceptance_2026-12.md)
