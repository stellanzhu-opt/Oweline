# Oweline 最终对齐与生产就绪报告

审计日期为 2026-12-13（Asia/Shanghai）。依据用户提供的同名收敛规格与 [12 月 2 日原始升级规格](Oweline_Final_Product_Upgrade_Technical_Spec_2026-12-02.md)。本报告记录实施结果，输入原件位于用户提供的 Downloads 路径。

## 当前代码与上线版本

GitHub `main`、已成功的部署任务和线上健康检查均对应基线 `b845624d41ab3a752fa5b2c1d9f0cf61e3fe889b`。与 12 月 11 日基线相比，原来被取消的制品作业已重跑成功，同一个 SHA 的 PostgreSQL 16、verify、e2e 和发布制品证据均齐。本轮另以 `release/frontend-alignment-2026-12` 分支交付候选，原本地检查点与既有未跟踪文件独立保留。

[基线](Oweline_Final_Alignment_Baseline_2026-12.md) · [CI 与制品](Oweline_Final_CI_Closure_2026-12.md) · [生产健康](https://www.oweline.com/api/health)

## 修复与回退

| 文件 | 原问题和候选行为 | 验证 |
| --- | --- | --- |
| `src/lib/reports/weekly-digest.ts`、`tests/weekly-digest.test.ts` | 周报把累计已付金额当成本周付款。付款仅来自已观察的逐笔台账，按该币种和最近七个完整 UTC 日显示。无台账或覆盖不完整均明示。 | 老行为被回归测试复现，测试覆盖台账不可用、部分覆盖、分币种及规则版本。 |
| `src/lib/reports/recovery-summary.ts`、`src/components/recovery-summary.tsx`、分享报告页面和 `src/app/dashboard/overview/page.tsx` | 概览和分享报告仍混入旧失败归因，跟进表使用 USD 及总额。候选保留显式标记的历史分享记录，移除概览旧计数，按币种和余额显示跟进金额，逐笔汇总显示实际版本。 | 本地回归和 Playwright，读取旧报告时保留版本字段兼容。 |
| `src/lib/dunning/engine.ts` | 已核对账款在取得发送交接锁之前仍可能被 Stripe 更新。候选在锁内复查租户连接和投影版本，变化时暂停和重新核对。 | 类型和现有回归。真实 provider 与专门的交接竞争验收待补。 |
| `src/lib/email/provider-policy.ts`、邮件设置和专项测试 | 对托管及自带 Resend 的客户应收用途阻断，设置页提示仍可复制草稿。 | 用例覆盖储存旧用途凭证后仍阻断、其他通道仍检查范围，以及独立系统与测试用途。[Resend 公布的政策](https://resend.com/legal/acceptable-use) |
| `src/app/page.tsx`、`src/content/home.ts`、`src/app/layout.tsx`、`src/app/opengraph-image.tsx`、`src/content/site.ts` | 将首页和 SEO 对齐为应收异常工作台，以标注示例数据的真实演示作为主入口，移除首页增量回款推算。 | 工作台浏览器新增 390px、1440px 路径。 |
| `src/app/pricing/page.tsx`、`src/content/pricing.ts`、集成页与 `src/content/library.ts` | 澄清非开放订阅的联系路径、修正中文规则配额，以及区分客户用途批准、内部配置与路线图。 | 现有价格、试用期限和套餐门禁保持原代码定义。 |
| `docs/runbook.md` 与 `src/content/docs/channels.ts` | 明确 ECS 生产部署唯一 Runbook，周报帮助同步逐笔口径和预览行为。 | 文档与运行入口交叉核查。 |

改动均无需 Schema、迁移、新环境变量或既有客户数据改写。可通过撤销相应应用改动回退。该应用差异未进入生产。仓库根 README、部署目录中的遗留叙事及法律条款不在当前编辑范围内，公开发布之前还需按权限处理。

## 验收与剩余条件

- [发布矩阵及 F1–F6](Oweline_Final_Release_Acceptance_2026-12.md)
- [归因读端和历史兼容](Oweline_Attribution_Read_Model_Audit_2026-12.md)
- [Stripe Sandbox 矩阵](Oweline_Stripe_Sandbox_Closure_2026-12.md)
- [邮件用途及供应商证据](Oweline_Email_Provider_Readiness_2026-12.md)
- [生产运行、备份与回退](Oweline_Production_Operations_Closure_2026-12.md)
- [网站和首次体验](Oweline_Website_Product_Alignment_2026-12.md)
- [前端整体实施与验收](Oweline_Frontend_Audit_2026-12.md)
- [套餐、Creem 和商业验证](Oweline_Commercial_Readiness_2026-12.md)

**最终商业放行结论为 NOT READY。** 还需真实 Stripe Sandbox、Creem 测试交易、外发用途及真实交付证据，以及可复查的生产异地恢复和运行开关状态。新的消缺版本也需独立的候选提交、完整 CI 和生产验证。
