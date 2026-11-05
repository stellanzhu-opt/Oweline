# Creem 契约核验清单（订阅变更上线前置项）

> 用途：Oweline 的自助升级 / 降级 / 周期变更依赖 Creem 的真实语义。本清单列出**必须在生产启用前得到书面确认或通过 sandbox 验证**的问题，以及每一项不成立时的降级预案。
> 访问日期基准：2026-11-03。官方文档入口：<https://docs.creem.io>。
> 状态：**未完成** —— 在第 1 节全部得到答复、且第 2 节 sandbox 矩阵通过之前，不得对生产用户开放自助变更。

---

## 1. 需要 Creem 官方书面确认的问题

请通过 Creem 支持工单逐条询问，要求书面答复（不接受"按 SDK 示例"作为答复）。

| # | 问题 | 为什么必须问 | 若答复为否 |
|---|---|---|---|
| 1 | `POST /v1/subscriptions/{id}/upgrade` 的 `update_behavior` 三个取值 `proration-charge-immediately` / `proration-charge` / `proration-none` 在**生产环境**的确切行为分别是什么？`proration-charge` 是否已废弃？ | 主指南与 SDK / Convex 文档互相矛盾（主指南称所有产品切换立即生效；SDK 与 Convex 称 `proration-none` 为次期生效）。我们必须知道 `proration-none` 是否会立刻改变 product。 | 若 `proration-none` 立即改变 product：降级必须走「取消自动续费 + 期末重购」，不得调用 upgrade。 |
| 2 | **同周期**升级（Starter 季付 → Growth 季付）后，订阅的 `current_period_start_date` / `current_period_end_date` 是否保持不变？下一账期是否仍为原账单日？ | 我们的产品决策是「保留原周期结束日，只补差价」。若 Creem 重置了计费锚点，这条决策无法通过 upgrade 端点实现。 | **触发预案**：升级一律降级为「期末生效」语义（等同降级路径），绝不发放未付款权益。UI 文案不变，只切换生效时机。 |
| 3 | 同一张订阅能否在 `every-month` / `every-three-months` / `every-year` 之间切换？计费锚点、既有信用、新周期金额、税费分别如何计算？ | 跨周期变更需要知道 Creem 的真实行为。 | 跨周期只走「期末重新选择并重新付款」，不调用 upgrade。 |
| 4 | 是否存在**原生**的"未来生效的产品变更 / 续费前钩子 / 续费前原子切换"机制？若没有，官方推荐如何避免旧价自动续费与新商品生效之间的竞态？ | 这是"期末生效"能否做成真正的一键操作的关键。 | 沿用 MVP：期末重购。 |
| 5 | 能否**现在**就设置未来的续费商品，同时保持当前已付周期与当前价格事实不变（同周期的 `proration-none` 方案）？ | 若支持，降级可做成"预约"而不必取消续费。 | 沿用 MVP：scheduled cancel + 期末重购。 |
| 6 | 是否提供订阅升级的 **quote / preview / hosted review** 接口？是否返回 credit、debit、tax 拆分？价格能否锁定？ | 我们目前展示的是**估算**。若 Creem 能给权威报价，页面才能显示"精确扣款"。 | 保持估算文案："以 Creem 最终账单为准"。禁止写"将精确扣款 $X"。 |
| 7 | 升级扣款失败、SCA 挂起或异步支付后，product、status、retry 分别如何变化？如何安全地取消一次未成功的升级而不误退款或重复扣款？ | 决定失败路径与 `unknown` 状态的处理。 | 失败请求停在 `awaiting_payment` 并转人工，界面显示"后续扣款风险"。 |
| 8 | upgrade 是否支持**幂等键**？保留多久？返回 200 但响应丢失时，如何按 request 重查以避免重复扣款？ | 我们用 `idempotencyKey` + 本地唯一索引防重，但远端重复扣款无法只靠数据库保证。 | 超时后必须先 GET 现状 + 查交易，不换 attempt 盲重试。 |
| 9 | 升级是否总会产生 `subscription.paid` 事件？正差额、0 金额、信用抵扣、失败分别有哪些事件与交易关联？ | **这是权益开���的唯一凭证来源**。 | 若无稳定的 paid 事件，改用"交易查询轮询 + 人工复核"，且自助升级保持关闭直到解决。 |
| 10 | 正式发票 PDF / credit note 是否有 API 或 URL？tax / refund / credit 的规范如何获取？ | 账单凭据模块目前只跳门户。 | 保持跳门户，不造下载按钮。 |
| 11 | `subscription.scheduled_cancel` 如何恢复（resume）？取消后重新购买的订阅与旧订阅的关系如何保证不会双扣？ | 我们在撤销预约时需要恢复原商品。 | 撤销预约改为"取消后由用户重新购买"，并在 UI 明确说明。 |
| 12 | 退款的官方流程是什么？商户自助调用退款 API 是否被允许？退款事件是否携带原交易 ID？ | 退款由 Creem 执行，我们需要知道如何把退款与权益回收对齐。 | 保持"资格判定 + 跳转客户门户"，退款事件只做人工核对。 |

---

## 2. Sandbox 契约矩阵（必须逐格记录 before/after）

每一格都要记录：升级前的 subscription（product / status / period_start / period_end / next_transaction）、升级后的同一组字段、产生的 transaction、产生的 refund、以及**全部**收到的 webhook。返回 200 不算通过。

| # | 场景 | 期望观察 |
|---|---|---|
| A1 | Starter 月付 → Growth 月付，`proration-charge-immediately` | period_end 是否不变；差额金额；是否产生一笔新交易 |
| A2 | Starter 季付 → Growth 季付 | 同上，额外确认账单锚点 |
| A3 | Starter 年付 → Growth 年付 | 同上；注意长期折扣的按比例口径 |
| A4 | Growth 季付 → Starter 季付，`proration-none` | **product 是否立即改变**；period_end 是否不变；是否退款 |
| A5 | Growth 季付 → Growth 月付，`proration-none` | 同上 |
| A6 | 余额为 0 的账户执行升级 | 是否被拒绝；是否产生任何权益信号 |
| A7 | 失败卡执行升级 | product / status / 事件序列；是否会留下"已升级但未付款" |
| A8 | 已 `scheduled_cancel` 的订阅执行 upgrade | 是否允许；结果 |
| A9 | 重复提交同一 upgrade（无幂等键） | 是否产生两次扣款 |
| A10 | 期末边界：period_end 前后各 5 分钟执行变更 | 是否出现旧价续费与新商品的双扣 |
| A11 | 手动 resend webhook（新的 event id） | 是否重复触发业务；我们的交易 ID 幂等是否挡住 |
| A12 | 事件乱序：`paid` 晚于 `canceled` 到达 | 我们的 segment 模型是否被篡改 |

---

## 3. 上线前必须满足的条件

- [ ] 第 1 节的 12 个问题全部得到书面答复或明确的产品决议
- [ ] 第 2 节的 12 格 sandbox 矩阵全部记录在案
- [ ] 合同已按答复结果固化（见 `src/lib/billing/lifecycle.ts` 的决策矩阵）
- [ ] 若第 2 项为否：已实现并验证「期末生效」降级预案（升级也走期末语义）
- [ ] 生产环境配置：`CREEM_API_KEY`、`CREEM_WEBHOOK_SECRET`、六个商品 ID、`RESEND_MODE` 等既有环境变量校验通过
- [ ] 回滚开关已验证：`BILLING_SELF_SERVE_UPGRADE` / `BILLING_SELF_SERVE_DOWNGRADE` / `BILLING_SELF_SERVE_CYCLE_CHANGE` 置为 `off` 后，新变更请求立即停止，但**已完成付款与已排期变更继续执行**
- [ ] 管理员账号在 UI、action、webhook、reconcile、mock 五条路径上均无法发起变更

---

## 4. 相关代码位置

| 关注点 | 文件 |
|---|---|
| 决策矩阵（唯一真源） | `src/lib/billing/lifecycle.ts` |
| 按比例计费 | `src/lib/billing/proration.ts` |
| Creem 响应解析与扩展调用 | `src/lib/billing/creem-contracts.ts` |
| 事件同步与付款凭证门槛 | `src/lib/billing/creem-events.ts` |
| 变更请求状态机 | `src/lib/billing/change-requests.ts` |
| 权益时段 | `src/lib/billing/entitlements.ts` |
| 回滚开关 | `src/lib/billing/flags.ts` |
