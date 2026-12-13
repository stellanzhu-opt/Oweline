# 公网 SEO 审计与候选变更

2026-12-13 对生产首页、定价和文档执行无缓存抓取。三个页面均返回 200。首页仍以失败付款追回为主，公开 head 未观测到 canonical。定价 canonical 指向 www，但 en 与 zh-CN alternate 同时指回同一个 URL。文档旧描述仍强调 Dunning，公开 head 未观测到 canonical。样本用于检查站内信号，未测量索引量、搜索量或排名。[首页](https://www.oweline.com/) · [定价](https://www.oweline.com/pricing) · [文档](https://www.oweline.com/docs)

| 搜索意图 | 候选入口 | 内容 |
| --- | --- | --- |
| B2B SaaS Stripe receivables management | `/stripe-receivables-management` | 账款工作台、异常分派、承诺与争议、付款证据 |
| Stripe invoice follow-up | `/stripe-invoice-follow-up` | 根据重试、认证、承诺和争议选择下一步 |
| Stripe external payment reconciliation | `/stripe-payment-reconciliation` | 核对银行参考号、区分已报告与已核实、避免重复计入 |

三个入口使用不同的工作示例和说明，交叉链接并从 Playbooks 可达，以现有可操作的示例工作台作视觉验证入口。未发布影射竞品缺失功能的比较页。目标词来自真实工作流和查询意图，未使用没有测量依据的流量或转化率预测。[Stripe Smart Retries](https://docs.stripe.com/billing/revenue-recovery/smart-retries)

- Sitemap 由内容目录显式收录有效的文档文章、Playbooks、Changelog、公开示例及专题页。文档栏目本身返回 404，故省略。未知实际修改日期时省略 `lastmod`。[Google sitemap 指南](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)
- 认证流程、管理员、工作台及报告网页使用 noindex。私人报告仍由链接持有者访问，并沿用原有效期。机器人可读取网页的 noindex，API 保持不抓取。[Google noindex 指南](https://developers.google.com/search/docs/crawling-indexing/block-indexing)
- 中文继续通过 Cookie 显示。合法域名和真实 canonical 指向同一页面；不声明指向同 URL 的语言 alternate。独立中文索引需在实际创建独立路由后处理。[Google 多语言指南](https://developers.google.com/search/docs/specialty/international/managing-multi-regional-sites)

上线后通过具备站点权限的 Google Search Console 和 Bing Webmaster Tools 检查 sitemap 接收、canonical 和索引状态。本轮无站点验证或搜索流量测量证据。

访问统计仅收录已知公开路由、注册入口和固定的演示报告。带 token 的私人报告路径和登录后 URL 不再从正常浏览器进入访问统计。后端使用精确路径白名单，既有历史记录未变更；如需核查历史统计的记录范围和保留期，须通过获准的生产审计。

验证覆盖 sitemap、robots 同源和访问统计路径门禁，专项 3 项通过。
