# ChargeRecover 前端重构方案 v3 · 对标 CC Switch 的商业化官网

> 历史设计稿说明：本文中的定价、年付、Slack/AI/API 等内容是当时的探索方案，不是当前产品承诺。当前事实以 `docs/产品说明_ChargeRecover.md` 与代码为准：Scale 为 Contact Sales，不做 `$249` 自助订阅，不销售未实现权益。

> 输入证据：
> 1. `ccswitch_rea/逆向分析报告.md`（§2 设计系统、§3 全局框架、§4 首页区块、§5–10 公共页面、§12 可访问性与性能、§13 移植指南）
> 2. `ccswitch_rea/i18n_zh_flat.txt`（638 条文案结构）、`assets_index-DP2atoYL.css`（设计令牌）
> 3. 当前项目：`charget/src/app/page.tsx`、`dashboard/layout.tsx`、`globals.css`、`components/ui.tsx`、`layout.tsx`、`package.json`
>
> 性质：**只做方案，不改业务逻辑与路由行为**。所有页面改造都必须保持现有 server action、API、数据库查询不变。

---

## 0. 结论先行

CC Switch 的"商业感"不是来自某一个视觉特效，而是来自 **6 个可复制的结构性机制**：

| 机制 | CC Switch 的具体做法（证据） | ChargeRecover 应该怎么做 |
|---|---|---|
| ① 暖色纸感设计系统 | 米色底 `38 28% 91%` + 暖橙主色 `15 65% 52%` + 分区明暗交替（报告 §2.1） | 采用「暖纸底 + Ember 橙主色 + Ink 深蓝」；把当前冷灰/靛蓝的"通用 SaaS 模板感"改成有记忆点的品牌 |
| ② 滚动感知的固定导航 | `fixed h-16/20`，scrollY>20 才出现毛玻璃+边框（§3.1） | 营销页统一固定导航；进入滚动后毛玻璃；6 个文字链 + 语言 + 登录 + 主 CTA |
| ③ 区块化首页节奏 | Hero → 信任条 → 功能 → 交互演示 → 技术 → 评价 → FAQ → CTA（§4 尾部 `di()`） | 同序复刻，但把"评价"换成**诚实的 ROI 计算器/前后对比**（无真实客户前不编造证言） |
| ④ 可交互产品演示 | 完整复刻桌面 App：3 场景 Tab + 侧栏 + 供应商卡 + MCP/Skills/会话/用量等 8 个子页（§4.4） | 做**恢复工作台演示窗**：失败分类 → 规则时间线 → 审批发送 → KPI 变化，3 个场景 Tab，纯前端 mock |
| ⑤ 完整内容矩阵 | 下载、文档（三段式+搜索+TOC）、更新日志、攻略、接入、赞助商（§5–10） | 定价、免费审计、帮助中心、Changelog、Playbooks、Integrations、Partners、法律页 |
| ⑥ 商业化细节纪律 | 每区块入场动画、hover 微动效、空态/加载/失败态、toast、a11y、SEO 引擎（§12–13） | 建立统一 `Reveal`/`SectionTitle`/`Toast`/`EmptyState` 规范；逐页验收 |

**一句话判断**：当前 ChargeRecover 只完成了"产品 + 一张简易落地页"，而 CC Switch 是"产品 + 一整套获客/信任/内容/转化站点"。差距主要在**站点面积**和**交互密度**，不在配色本身。

---

## 1. 现状诊断（证据驱动）

### 1.1 当前实现盘点

| 维度 | 现状 | 证据 |
|---|---|---|
| 营销首页 | 单页：Hero + How it works(3 卡) + Features(3 卡) + CTA 横幅 + 一行页脚 | `src/app/page.tsx`（约 6KB） |
| 导航 | 仅 Logo + 语言切换 + Sign in；`sticky` 毛玻璃 | `page.tsx` header |
| 设计令牌 | 冷灰 `#f6f7f9` + 靛蓝 `#4f46e5` + 深色侧栏 | `globals.css` |
| 组件库 | Button/Card/Badge/Input/Select/Table/StatCard/PageHeader，cva 变体 | `components/ui.tsx` |
| 动效 | 仅 Tailwind hover；无滚动入场、无跑马灯、无演示状态机 | `page.tsx` |
| 公共页面 | `/`、`/login`、`/signup`、`/audit`、`/audit/report/[token]` | 路由清单 |
| 内容页面 | 无定价、文档、Changelog、Playbooks、Integrations、Partners、法律页 | 无对应文件 |
| SEO | 全局单一 title/description；无 per-page metadata、无 sitemap/robots、无 JSON-LD、无 hreflang | `src/app/layout.tsx` |
| 主题 | 强制单浅色（`color-scheme: light`） | `globals.css` |
| 依赖 | 无 framer-motion、无 react-markdown、无 Radix | `package.json` |

### 1.2 与 CC Switch 的关键差距

1. **信任面积不足**：访客看不到定价、FAQ、数据安全说明、帮助文档、更新记录 —— B2B 采购者最关心的"我能不能信你、出问题找谁"全部缺失。
2. **产品价值不可视**：只有 3 张功能卡，没有"点一下就看到产品如何工作"的演示。CC Switch 转化率的核心资产是 §4.4 的可交互 App 演示。
3. **文案层级单薄**：当前 Hero 只有一句 H1 + 一句 sub；CC Switch 用"徽章 → H1 → slogan → 双 CTA → 平台兼容注"五层递进（§4.1）。
4. **视觉节奏平坦**：整页同一底色、同一卡片密度；CC Switch 用 `bg-muted/30` 交替 + 深色代码窗 + 渐变 CTA 制造呼吸感（§2.3、§4.5、§4.8）。
5. **获客引擎缺失**：没有 Playbooks/SEO 文章，没有可分享的免费审计报告入口矩阵，没有 Partner/联盟计划。
6. **工程化细节缺失**：无 404、无 sitemap、无 OG 图、无 reduced-motion、无统一空态/加载态。

### 1.3 可借鉴 / 不可照搬

**借鉴（结构层）**：导航结构、区块顺序、设计令牌体系、动效参数、演示窗工程技巧（缩放容器）、文档三段式、FAQ 手风琴、CTA 收尾、SEO 引擎、a11y/性能预算。

**不照搬（内容层）**：
- ❌ 不复制 CC Switch 的品牌名、logo、橙红渐变的具体色值、文案、赞助商名单、GitHub 数据条。
- ❌ 不做"下载中心/manifest/深链接协议"——我们没有桌面客户端。
- ❌ **不编造用户评价、客户 logo、Stars 数、下载量**。B2B 金融产品造假是致命信任风险。评价区在拿到真实授权案例前，用"ROI 计算器 + 工作流前后对比"替代。
- ❌ 不默认开启暗色主题（见 §14 决策项）。

---

## 2. 新信息架构（IA）与路由

### 2.1 目标站点地图

```
公开营销站（可被搜索引擎索引，语言前缀 /en /zh）
├── /                       首页（营销）
├── /pricing                定价（对标 CC Switch 下载页的"决策页"角色）
├── /audit                  免费应收健康检查（对标深链接生成器的"免费工具"角色）
│   └── /audit/report/[token]   报告页（可分享）
├── /docs                   帮助中心（三段式：侧栏 / 正文 / TOC）
│   └── /docs/[section]/[item]
├── /playbooks              回款实战手册（对标 tutorials）
│   └── /playbooks/[slug]
├── /changelog              产品更新日志
│   └── /changelog/[version]
├── /integrations           集成与开发者（对标 integrate）
├── /partners               合作伙伴计划（对标 sponsors，但内容真实化）
├── /privacy /terms /dpa    法律与合规
└── /404                    自定义 404

应用（登录后，cookie 语言，不索引）
├── /login /signup
└── /dashboard/*            现有 7 个功能页 + backfill
```

### 2.2 语言路由策略（低风险方案）

不重构现有目录，采用 **middleware rewrite**：

- 公网访问 `/en/pricing`、`/zh/pricing` → middleware 识别前缀 → 写入 `lang` cookie → `rewrite` 到内部 `/pricing`。
- 直接访问无前缀营销页 `/pricing` → 302 到 `/{cookie或Accept-Language}/pricing`。
- `/dashboard/*`、`/api/*`、`/audit/report/*` 保持无前缀，避免破坏认证重定向与分享链接。
- 内部所有营销链接统一用 `<MarketingLink>` 自动加当前语言前缀；`canonical`/`hreflang` 由 metadata 生成。

> 证据：CC Switch 使用 `/{lang}` 前缀 + 语言切换时"重写 pathname 语言前缀并保留 query/hash"（报告 §3.1）。这是 SEO 与分享体验的标准做法，且与我们当前 cookie i18n 兼容。

---

## 3. 设计系统 v3（精确规格）

### 3.1 品牌方向

**暖纸底 + Ember 橙 + Ink 深蓝**。理由：
- 金融回款产品的核心情绪是"紧迫但不冰冷"；橙红代表"待处理/提醒"，比通用靛蓝更有记忆点（对标 CC Switch 的暖色策略，§2.1）。
- 深蓝作为数据/图表/次级强调，保留金融信任感。
- 暖灰纸底降低大面积纯白的刺眼感，也让卡片层级更自然。

### 3.2 颜色令牌（Tailwind v4 `@theme inline`）

| 令牌 | 浅色值（HSL） | 用途 |
|---|---|---|
| `--background` | `36 33% 96%` | 页面暖纸底 |
| `--foreground` | `222 30% 12%` | 主文字 Ink |
| `--card` | `0 0% 100%` | 卡片 |
| `--muted` | `36 22% 92%` | 弱化面/交替区 |
| `--muted-foreground` | `220 12% 42%` | 次级文字 |
| `--border` | `34 20% 85%` | 边框 |
| `--primary` | `14 72% 50%` | Ember 橙（主按钮/选中/强调） |
| `--primary-foreground` | `0 0% 100%` | — |
| `--secondary` | `14 60% 94%` | 主色柔底 |
| `--secondary-foreground` | `14 65% 35%` | 主色深字 |
| `--accent` | `224 64% 52%` | 数据/链接/次强调（Indigo） |
| `--success` | `152 55% 36%` | 已回款 |
| `--warning` | `36 92% 45%` | 待审批/临期 |
| `--destructive` | `0 70% 50%` | 硬拒付/争议 |
| `--sidebar` | `222 47% 9%` | 后台深色侧栏（保留） |
| `--sidebar-foreground` | `210 25% 82%` | — |
| `--chart-1` | `224 64% 52%` | 0–30 天（靛蓝） |
| `--chart-2` | `36 92% 50%` | 31–60 天（琥珀） |
| `--chart-3` | `0 72% 52%` | 61+ 天（红） |
| `--radius` | `0.75rem` | 全局圆角 |

**硬规则**：所有成对的 `bg/text` 必须使用同一语义令牌；禁止 `bg-white + 未指定 text` 的组合。新增视觉 QA 脚本：截图后检测纯白背景上的白色文字（延续上一轮修复的防回归思路）。

### 3.3 排版

- 字体栈：`ui-sans-serif, system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei"`（不引入在线字体，保留离线可用性）。
- 金额/数字：`tabular-nums`。
- 标题刻度（桌面）：
  - `display-xl` 64/72，700，-0.03em（仅首页 Hero）
  - `display-lg` 44/52，700（页面 H1）
  - `display-md` 32/40，650（区块 H2）
  - `display-sm` 24/32，600（卡片 H3）
- 正文 15–16px / 1.65；营销页段落最大宽度 65ch。

### 3.4 间距与容器

- 容器：`mx-auto w-full max-w-[1400px] px-6 lg:px-8`。
- 区块节奏：移动 `py-16`，平板 `py-20`，桌面 `py-28`（对标 `.section-y` 4/5/8rem，§2.2）。
- 卡片内边距：`p-6`（常规）/`p-8`（重点卡）。
- 网格间距：`gap-6`（卡片）/`gap-8`（大区块）。

### 3.5 动效令牌

| 令牌 | 值 | 用途 |
|---|---|---|
| `--ease-out-expo` | `cubic-bezier(0.22, 1, 0.36, 1)` | 入场/位移动画 |
| `--dur-micro` | `150ms` | hover/focus |
| `--dur-base` | `300ms` | 按钮/卡片状态 |
| `--dur-reveal` | `600ms` | 滚动入场 |
| 交错 | `80ms` | 卡片列表 stagger |

实现方式：**零新依赖**。新增 `Reveal` 客户端组件（IntersectionObserver + CSS transition），替代 CC Switch 的 framer-motion `whileInView`；`prefers-reduced-motion` 时直接显示。证据：CC Switch 动画均为 opacity+y 20–40px、0.5–0.8s、once（§2.3），CSS 完全可以等价实现。

### 3.6 组件升级清单（`components/ui.tsx` 拆分）

| 组件 | 新增/调整 |
|---|---|
| `Button` | 新增 `hero`（主色实心+阴影+hover scale-[1.02]）、`heroOutline`；size 增 `xl`（h-14 px-8 text-base） |
| `Card` | 默认 `rounded-2xl`；新增 `interactive`（hover:-translate-y-0.5 hover:shadow-lg hover:border-primary/30） |
| `Badge` | 新增 `soft-primary`、`outline` 变体 |
| `SectionTitle` | 新组件：eyebrow + H2 + 副题，统一 `Reveal` |
| `Reveal` | 新组件（client），支持 delay/direction |
| `Accordion` | 新组件（原生 details/summary 样式化，零依赖，键盘天然可用） |
| `Tabs` | 新组件（button + aria-pressed，pill 样式） |
| `Toast` | 新轻量客户端组件（context + 右下角，3.2s 自动消失；用于演示区"已复制/已批准"） |
| `EmptyState` | 新组件（图标 + 标题 + 说明 + CTA），用于所有列表页 |
| `Skeleton` | 新组件（列表/卡片加载态） |
| `Stat` | 由 StatCard 扩展：delta（+/-）+ sparkline 插槽 |

> 注意：`ui.tsx` 目前单文件 7.5KB，重构时拆为 `components/ui/{button,card,badge,...}.tsx` 并保留 barrel export `@/components/ui`，确保 30+ 处引用零改动。

---
## 4. 全局框架（导航 / 页脚 / 语言 / 404 / SEO）

### 4.1 顶部导航（对标 §3.1）

**结构**：`fixed top-0 inset-x-0 z-50 h-16 md:h-20`

- 初始透明（首页）或 `bg-background/80`（内页）；`window.scrollY > 20` → `backdrop-blur-xl border-b border-border shadow-sm`，切换用 `transition-colors duration-300`。
- 左：Logo 方块（`size-9 rounded-xl bg-primary text-primary-foreground`，内含 `Zap`）+ 品牌名 `font-bold tracking-tight` + 可选版本 pill（首页 Hero 内单独展示，导航不放）。
- 中（`hidden lg:flex gap-8`）：`产品`（锚点 `/#features`）、`定价`、`文档`、`Playbooks`、`Changelog`、`Partners`；`text-sm text-muted-foreground hover:text-foreground transition-colors`。
- 右：语言下拉（地球图标 + `EN / 中文`）→ 主题（Phase 2）→ `Sign in`（ghost）→ `Start free`（primary，`h-9 px-4`）。
- 移动端：汉堡按钮 `aria-expanded` → 全屏抽屉（`fixed inset-0 bg-background/95 backdrop-blur`），链接逐项 `translate-y-2 → 0` 80ms 阶梯；底部固定 `Start free` 大按钮。

**语言下拉规格**：`role="listbox"`；按钮 `aria-haspopup="listbox"`；选项点击后 `router.push` 到同路径的另一语言前缀并保留 query/hash；当前项打勾 + `bg-accent`；Escape/点击外部关闭；焦点环可见。

> 现状对比：当前导航只有 Logo + 语言 + Sign in，且 `sticky` 而非 `fixed`，无滚动感知、无产品链接、无主 CTA（`page.tsx` header）。这是"模板感"的第一来源。

### 4.2 页脚（对标 §3.2）

`bg-background border-t`，`py-16 md:py-20`，5 列（桌面）：

1. 品牌列（span 2）：Logo + 一句话定位 `Get failed payments paid, without chasing customers.` + 底部一行 `Read-only Stripe access · SOC 2 roadmap`（真实状态才写，未完成前改为 `Read-only Stripe access`）。
2. 产品：Features、Pricing、Free health check、Changelog。
3. 资源：Docs、Playbooks、Integrations、API（coming soon）。
4. 公司：About、Partners、Security、Contact。
5. 法律：Privacy、Terms、DPA、Unsubscribe。

底部：`© 2026 ChargeRecover` + 语言切换 + `Built for Stripe B2B teams`。**不放虚假的社交证明数字**。

### 4.3 404 页（对标 §3.4）

居中卡片：大号 `404`（`text-7xl font-black text-primary/20`）+ `Page not found` + 一句"链接可能已过期，或页面已移动" + 双 CTA（回首页 / 打开文档）。`robots: noindex`。

### 4.4 SEO / 元信息引擎（对标 §3.3）

每个公开路由用 Next.js `generateMetadata` 输出：

- `title` 模板：`{页面名} · ChargeRecover`；首页：`ChargeRecover — Recover failed payments without chasing customers`
- `description`、`keywords`（克制，不堆砌）
- `alternates.canonical` + `alternates.languages`（`en` / `zh-CN` / `x-default`）
- OpenGraph（1200×630，动态生成 `opengraph-image.tsx`，使用暖纸底 + Ember 渐变 + 页面标题）
- Twitter Card `summary_large_image`
- `sitemap.ts` + `robots.ts`（dashboard/api 禁止索引）
- JSON-LD：
  - 全站 `Organization` + `WebSite`
  - 首页 `SoftwareApplication`（name/applicationCategory/offers）
  - FAQ 区 `FAQPage`（与页面可见问答完全一致）
  - Playbooks 详情 `Article`（author/datePublished）
- `<html lang>` 由路由语言决定（当前由 cookie 决定，`layout.tsx`）。

---

## 5. 首页逐区块规格（对标 §4，顺序与参数直接映射）

> 区块顺序：Hero → 集成信任条 → 功能区 → 交互式演示 → 工作原理 → 安全/技术区 → ROI 计算器 → FAQ → CTA。整体高度约 6–7 屏，桌面端每个区块 `py-28`。

### 5.1 Hero（对标 §4.1 `Wr()`）

**布局**：`relative pt-28 pb-16 lg:min-h-[92vh] lg:flex lg:items-center`。

- 背景三层：`bg-background` + 顶部径向暖光 `radial-gradient(ellipse 60% 50% at 50% 0%, primary/12, transparent 70%)` + 60px 网格（`bg-[linear-gradient(...)] opacity-[0.18]`，mask 到顶部）。
- 容器 `max-w-[1400px]`，桌面 `grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-12 items-center`。
- **左列（从上到下）**：
  1. 版本徽章 pill：`v1.2 · Live on Stripe Connect`（`border-primary/20 bg-primary/10 text-primary text-xs font-medium`）
  2. H1（`text-4xl sm:text-5xl xl:text-6xl font-bold tracking-[-0.03em] leading-[1.05]`）：
     - EN: `Recover failed payments before they become bad debt.`
     - 关键词高亮：`failed payments` 用 `text-primary`（不做整句渐变）
  3. 副标题（`mt-6 text-lg text-muted-foreground max-w-xl`）：
     - `ChargeRecover connects to Stripe, classifies every decline, and runs approval-first follow-ups across email and Telegram. You stay in control — we keep the cash moving.`
  4. 双 CTA（`mt-8 flex flex-wrap gap-3`）：
     - 主：`Run a free health check`（hero，ArrowRight，`shadow-lg shadow-primary/20 hover:shadow-xl`）
     - 次：`See how it works`（outline + `bg-background/60 backdrop-blur`，锚点 `#demo`）
  5. 信任注（`mt-4 text-xs text-muted-foreground`）：`Read-only Stripe access · No card required · Live in 5 minutes`
- **右列（lg+）**：`DemoWindow`（见 §6），外面套 `relative` 光晕 `absolute -inset-8 bg-gradient-to-br from-primary/20 via-accent/10 to-transparent blur-3xl`。
- **入场**：左列文案 `Reveal` delay 0/80/160ms；右列 `Reveal direction="left" delay=200ms`；全部 `once`。

### 5.2 集成信任条（对标 §4.2 赞助商横条）

替代"赞助商"，做**集成能力条**（诚实、可验证）：

- `bg-muted/40 border-y border-border/60 py-8`。
- 文案：`Works with the tools your finance stack already uses`（小号 eyebrow 居中）。
- 一排等距 logo/文字标记：`Stripe`、`Resend`、`Telegram`、`WhatsApp (coming soon)`、`Slack (coming soon)`；灰度 `opacity-60 hover:opacity-100`，不伪造客户 logo。
- 右侧链接：`See all integrations →` → `/integrations`。

> 为什么这样改：CC Switch 用赞助商条建立"生态感"（§4.2）。我们没有赞助商，但有真实集成生态；用集成条达到同样信任效果且不造假。

### 5.3 功能区（对标 §4.3 `Qr()`，id=features）

- `SectionTitle`：eyebrow `WHY CHARGERECOVER`；H2 `Everything you need to get paid, without the chasing`；副题一句。
- 标题下**指标条**（真实能力数字，不伪造客户数据）：
  - `4` 类失败原因自动分类
  - `Day 0 / 7 / 14 / 30` 默认催收节奏
  - `2` 个触达通道（Email · Telegram）
  - `100%` 发送前人工审批（默认）
- 六卡 `md:grid-cols-2 lg:grid-cols-3 gap-6`，父级 `Reveal` stagger 80ms：
  1. **Declines, decoded** — 软拒付/过期卡/硬拒付/未付发票四类自动归类，给出建议动作。
  2. **Cadences that fit the reason** — 按失败类别与逾期天数匹配节奏与语气，而不是一套模板打天下。
  3. **Approval-first automation** — 默认所有消息进入审批队列，一键批准/跳过/暂缓；信任建立后可逐类自动发送。
  4. **One queue, every channel** — 邮件与 Telegram 通知统一进发件箱；WhatsApp 在路线图中（明确标注 coming soon）。
  5. **Attribution you can defend** — 区分 Stripe 自动重试挽回与我方跟进挽回，ROI 可解释。
  6. **Audit-ready by default** — 免费健康检查、账龄分布、可分享报告与 CSV 导出。
- 卡片视觉：`rounded-2xl border bg-card p-7 hover:-translate-y-1 hover:shadow-xl hover:border-primary/30 transition-all duration-300`；图标块 `size-12 rounded-xl bg-primary/10 text-primary`，hover `scale-110`（对标 §4.3）。

### 5.4 交互式产品演示（对标 §4.4，本站核心）

独立章节，id=`demo`，`bg-muted/40 py-28`，规格见 §6。标题：`See the recovery workflow, not a screenshot`，副题：`Switch scenarios below — triage a decline, preview a cadence, approve a follow-up.`

### 5.5 工作原理（对标 §4 的叙事节奏）

- H2 `From failed payment to recovered cash in three steps`；三步横向时间线（桌面 `grid-cols-3`，连接线 `absolute top-8 h-px bg-border`）。
- Step 1 `Connect Stripe (read-only)`：OAuth 一键授权，只读权限，不触碰资金。
- Step 2 `We classify and draft`：每条失败付款自动归类并生成对应节奏的草稿。
- Step 3 `You approve, money returns`：审批后发送；Stripe 自动重试与我方跟进分开归因。
- 每步：`size-12` 圆形编号（`bg-primary text-primary-foreground font-bold`）+ 图标 + 标题 + 2 行说明；`Reveal` stagger。

### 5.6 安全 / 技术区（对标 §4.5 `ri()`）

- `lg:grid-cols-2 gap-16`。
- 左：eyebrow `BUILT FOR FINANCE TEAMS`；H2 `Read-only by design. Auditable by default.`；一段说明；**深色代码窗**（`bg-[#12141a] rounded-xl shadow-2xl`）：
  - 标题栏：三个圆点 + `stripe/webhook · payment_intent.payment_failed`
  - 代码（等宽、`text-[13px]`）：
    ```json
    {
      "event": "payment_intent.payment_failed",
      "decline_code": "insufficient_funds",
      "class": "soft",
      "next_action": "retry_day_3_then_email"
    }
    ```
  - 右侧小徽章：`idempotent · event.id`、`org-scoped`。
- 右：三条特性（图标 + 标题 + 说明）：
  1. `Read-only Stripe Connect` — 只读取发票与失败事件，无权发起扣款或退款。
  2. `Idempotent webhooks` — 重复事件按 `event.id` 去重，不会重复催收。
  3. `Org-level isolation` — 所有查询按组织作用域过滤，数据互不可见。

### 5.7 ROI 计算器（替代 §4.6 用户评价，诚实且高转化）

- `bg-muted/40`，`max-w-4xl` 居中，`rounded-3xl border bg-card p-8 md:p-12 shadow-sm`。
- H2 `What are failed payments costing you?`；副题 `Adjust your monthly failed-invoice volume. This is an illustration, not a guarantee.`
- 交互：
  - 滑块 1：月失败发票金额 `$5,000 – $500,000`（默认 `$40,000`），`tabular-nums` 实时显示。
  - 滑块 2：预期挽回提升 `5% – 25%`（默认 `12%`）。
  - 输出：`Estimated recovered / month` 大数字（`text-4xl font-bold text-primary`）+ `Estimated annual impact` 小字。
  - 按钮：`Run a free health check on my data` → `/audit`。
- 必须显示免责声明：`Illustrative estimate based on the inputs above. Actual results depend on your invoice mix and customer behavior.`
- 为什么替换评价：没有真实客户授权前，编造评价会毁掉 B2B 信任；计算器提供同等甚至更强的"价值可视化"。

### 5.8 FAQ（对标 §4.7 `li()`）

- `max-w-3xl`；Radix 换成原生 `<details>`，`rounded-xl border px-6 py-4 open:shadow-md`。
- 6 问（EN 文案见 §12）：
  1. Does ChargeRecover move money? → No, read-only.
  2. What Stripe permissions do you need?
  3. Will messages send without my approval?
  4. Which channels are supported today?
  5. What happens after the 14-day trial?
  6. Is my data isolated from other customers?
- 底部 `Still have questions? Talk to us →`（mailto）。

### 5.9 结尾 CTA（对标 §4.8 `ui()`）

- 整幅 `rounded-3xl` 或全宽 `bg-gradient-to-br from-primary via-primary to-[#b93815] text-primary-foreground`；叠加网格 `opacity-10` + 两团呼吸光球（CSS keyframes 8s，尊重 reduced-motion）。
- H2 两行：`Find out what your failed payments are costing you.` / `Then get them back.`
- 按钮：白底 `Run a free health check` + 白描边 `See pricing`；注 `No card required · Read-only Stripe access`。

---
## 6. 核心组件：交互式产品演示窗（对标 §4.4）

> 这是整个重构中**投入产出比最高、也最贵**的一项。CC Switch 用完整 App 复刻承载"产品真的长这样"的信任；我们必须做同构但更聚焦的版本。原则：**纯前端 mock、零后端调用、复用真实设计令牌、可被键盘操作。**

### 6.1 外层：缩放适配（照搬 CC Switch 的工程技巧）

- 演示窗逻辑尺寸固定 `1120 × 680`；外层 `ref` 测量可用宽度 `w`，`scale = min(1, w / 1120)`；窗口 `transform: scale(scale)`、`transform-origin: top left`，外层高度设为 `680 * scale`，避免留白。
- 容器：`rounded-2xl border border-border bg-card shadow-2xl overflow-hidden`；外层光晕 `-inset-6 bg-gradient-to-br from-primary/15 to-accent/10 blur-3xl`。
- `<lg` 不渲染缩放窗（`hidden lg:block`），改为静态截图卡或纵向卡片列表（性能与可读性）。

### 6.2 场景 Tab（对标 §4.4 的三场景 pill）

`role="tablist"`，三个 pill：

1. **Triage** — 失败分类（默认）
2. **Cadence** — 催收节奏
3. **Approval** — 审批与回款

激活态 `bg-primary text-primary-foreground shadow-md`；未激活 `text-muted-foreground hover:bg-muted`；切换时重置选中项并触发 200ms 淡入。每个 Tab 下方一行 `text-xs text-muted-foreground` 解释当前场景。

### 6.3 窗口骨架（所有场景共用）

模仿真实后台，但只用静态 mock：

```
┌ 标题栏 (h-11, bg-muted/60, border-b) ─────────────────────────────┐
│ ● ● ●   ChargeRecover   [mock badge]            ⌘K  ·  Demo Co     │
├ 侧栏 (w-56, bg-sidebar) ─┬ 内容区 (bg-background) ───────────────┤
│ Logo + brand            │ 场景内容（见 6.4-6.6）                  │
│ Overview (active)       │                                          │
│ Invoices                │                                          │
│ Approvals (3)           │                                          │
│ Rules                   │                                          │
│ Outbox                  │                                          │
│ Settings                │                                          │
│ ── plan card ──         │                                          │
│ Trial · 9 days left     │                                          │
└─────────────────────────┴──────────────────────────────────────────┘
```

- 侧栏项不可真实跳转（`type="button"`），仅当前场景高亮；`Approvals` 显示红色计数徽章。
- 顶部 mock badge：`DEMO DATA`（`bg-warning/15 text-warning`）；不写"live"。
- 右上角显示 `Demo Co`（seed 里的真实演示组织名），强化"这就是产品"。

### 6.4 场景 A：Triage（失败分类）

- 内容区：KPI 行（待回款 `$48,250` / 逾期 `$31,400` / 本月已挽回 `$12,880`）+ 失败付款列表（4 行）。
- 每行：客户名、金额、失败原因 chip（`Insufficient funds` amber / `Expired card` sky / `Hard decline` red / `Invoice unpaid` slate）、账龄、右侧 `View` 按钮。
- 点击一行 → 右侧抽屉（`w-80 border-l bg-card p-6`）：
  - 失败码原文（等宽字体 `insufficient_funds`）
  - 分类结果 `Soft decline` + 一句建议 `Retry in 3 days, then email a payment link.`
  - 时间线预览（Day 0 / Day 3 / Day 7）
  - 按钮 `Preview follow-up`（切到 Cadence 场景）
- 交互反馈：选中行 `bg-primary/5 border-l-2 border-primary`；抽屉 200ms 滑入。

### 6.5 场景 B：Cadence（催收节奏）

- 内容区：左侧规则画布（Day 0 / 7 / 14 / 30 四个节点，纵向时间线连接），右侧邮件预览卡。
- 顶部类别切换 chips：`Soft decline` / `Expired card` / `Hard decline` / `Invoice unpaid`，切换时时间线与预览同步变化（mock 数据 4 套）。
- 规则节点：`Day 0 · Retry + friendly reminder`、`Day 7 · Payment link + due-date reminder`、`Day 14 · Firmer tone, CC billing contact`、`Day 30 · Final notice, requires approval`。
- 预览卡：主题、收件人、正文前 3 行、`Unsubscribe` 页脚；底部按钮 `Approve & send`（切到 Approval 场景并 toast）。
- 右侧显示 `Tone` 选择（Friendly / Neutral / Firm）——纯展示，切换时改预览文案（mock）。

### 6.6 场景 C：Approval（审批与回款）

- 内容区：审批队列（2-3 行）+ 右侧"恢复归因"卡。
- 行：客户、金额、规则、状态 badge（`Awaiting approval`）、`Approve` / `Skip` 按钮。
- 点击 `Approve`：
  1. 行状态 → `Sent`（success badge）；
  2. 顶部 KPI `Recovered this month` 数字 +此行金额（动画 300ms count-up，尊重 reduced-motion）；
  3. 右下角 toast：`Follow-up queued to finance@acme.com`（3.2s）；
  4. 归因卡更新：`Stripe auto-retry 62% / Your follow-up 38%` 双色条。
- 点击 `Skip` → 行淡出 + toast `Skipped — no message sent`。

### 6.7 数据与实现边界

- 所有 mock 数据放 `src/components/marketing/demo/data.ts`（不读 DB、不调 API）。
- 组件全部 `"use client"`，但整个 DemoWindow 用 `next/dynamic` 懒加载（`ssr:false`），避免拖慢首页 LCP。
- 状态机：`{ scenario: "triage"|"cadence"|"approval", selectedInvoiceId, approvedIds:Set, toast }`，用 `useReducer`。
- 可测试性：`demoReducer` 抽成纯函数并加 Vitest（场景切换、批准更新 KPI、跳过不改 KPI）。

---

## 7. 公共页面规格

### 7.1 定价 `/pricing`（对标 §5 下载页的"决策页"角色）

**为什么用定价对标下载页**：CC Switch 的下载页是"选择正确分发版本"的决策页；我们的等价决策是"选择正确套餐"。两者都需要自动推荐 + 全量对比 + 校验/FAQ。

- Hero：badge `14-day free trial · No card required`；H1 `Pricing that scales with your receivables`；副题；月付/年付切换（年付显示 `2 months free`，Phase 2 再接 Stripe annual price）。
- **套餐推荐器**（对标平台检测）：输入 `Monthly invoiced volume`（数字输入或 slider），实时高亮推荐套餐：
  - `≤ $40k` → Starter
  - `$40k–$200k` → Growth
  - `> $200k` → Scale
  - 推荐卡显示 `Recommended for your volume` 徽章 + `border-primary ring-2 ring-primary/20`。
- 三卡（复用 billing 页数据源 `TIERS`，禁止双份写死）：
  - Starter `$49/mo`，`Up to $40k/mo invoiced`，9 项功能。
  - Growth `$119/mo`，`Up to $200k/mo invoiced`，推荐标记。
  - Scale `$249/mo`，`Up to $1M/mo invoiced`。
  - 每卡 CTA：`Start 14-day trial`；底部小字 `Cancel anytime`。
- **完整对比表**：功能行 × 3 列（✓ / — / 数量），包含规则数量、审批队列、CSV、通知、委派、路由、自定义域名、Slack（coming）、AI 起草（coming）、API（coming）；`sticky` 表头。
- FAQ 4 条：试用到期后发生什么、超额如何计费、能否随时取消、是否支持年付。
- 底部 CTA：`Not sure which plan? Run a free health check first.`

### 7.2 免费健康检查 `/audit`（对标 §11 深链接生成器）

现有 `/audit` 只有一张卡（`src/app/audit/page.tsx`）。升级为完整转化页：

- Hero：badge `Free · 2 minutes`；H1 `How much cash is stuck in failed payments?`；副题；右侧"示例报告"缩略卡（账龄三色条 + 逾期总额 + 自动挽回比例）。
- 三步说明：`Run on demo data` → `See your aging + auto-retry ratio` → `Get a shareable report`。
- 主 CTA 卡：保留现有 `runAuditAction`（匿名跑 demo 数据）；live 模式显示 Stripe 只读连接按钮（现有逻辑不动）。
- 信任注：`No Stripe key required for the demo · Read-only when you connect`。
- 报告页（`/audit/report/[token]`）升级：顶部品牌 + 生成时间 + KPI 四卡 + 账龄条 + 自动/我方归因 + `Book a 15-min walkthrough` CTA + `Copy link`（toast）。
- 空态/错误态：token 无效 → `This report link is invalid or expired` + 回 `/audit`。

### 7.3 帮助中心 `/docs`（对标 §6）

- 布局：桌面 `grid-cols-[16rem_minmax(0,1fr)_14rem]`，左右栏 `sticky top-28`；移动端抽屉。
- 侧栏 5 组（带图标）：
  1. Getting started：What is ChargeRecover / Connect Stripe / Your first recovery
  2. Failure handling：Decline codes / Soft vs hard / Retry logic
  3. Dunning rules：Cadence basics / Tone & routing / Approval queue
  4. Channels：Email setup / Telegram setup / WhatsApp (roadmap)
  5. Billing & security：Plans & trial / Data isolation / Export & delete
- 内容加载：**Phase 2 采用 `public/docs/{lang}/{section}/{item}.md` + `react-markdown` + `remark-gfm`**（唯一新增内容依赖，理由：文档是可编辑资产，TSX 写死不可维护）。构建期校验所有 md 存在，缺失则构建失败。
- 右侧 TOC：从 h2/h3 生成；滚动高亮当前节。
- 搜索：`⌘K`/`Ctrl+K` 打开模态，索引侧栏标题 + 正文首段；最多 8 条；↑↓/Enter/Escape；空结果提示。
- 页脚：`Edit this page on GitHub`（仓库地址待定，未开源则隐藏）+ 上/下一篇。
- 加载/失败态：`Skeleton` 3 行 / `Couldn't load this page` + Retry。

### 7.4 更新日志 `/changelog`（对标 §7）

- 数据：`src/content/changelog.ts`（版本号、日期、标题、摘要、正文 md、tag）。
- 列表：左侧竖向时间线；每条 `version chip + date + title`；点击进入 `/changelog/[version]`。
- 详情：正文 + 右侧 `In this release` TOC + 底部上/下一版。
- 锚点：`#v1-2-0` 深链自动定位；右下角 FAB `All versions` 打开版本选择弹层。
- 首发补录 v1.0 / v1.1 / v1.2 三条真实记录（依据 git 历史与 docs/产品说明）。

### 7.5 Playbooks `/playbooks`（对标 §8 攻略）

- 列表 Hero：badge `Practical recovery playbooks`；H1 `Playbooks for getting paid`；`Submit a playbook` 按钮（mailto）。
- 筛选 chips：`All / Decline codes / Cadence / Channels / Stripe / Compliance`。
- 卡片网格：封面（纯 CSS 渐变 + 大图标，不依赖图片）、分类 badge、标题、摘要、`{n} min read`、日期。
- 首批 10 篇（SEO 资产，内容由真实产品能力支撑）：
  1. `insufficient_funds` 的 30 天回收剧本
  2. 过期卡：为什么 Day 0 提醒比 Day 14 有效
  3. 硬拒付（do_not_honor / stolen_card）该不该自动重试
  4. Stripe 自动重试 vs 人工跟进：如何正确归因
  5. B2B 催收邮件的 5 个合规红线
  6. Telegram 内部通知：让财务在 30 秒内看到大额失败
  7. 审批队列设计：为什么"默认不自动发送"更赚钱
  8. 账龄 30/60/90：什么时候该停止催收
  9. 用 Webhook 幂等避免重复催收
  10. 从 0 搭建应收健康检查
- 详情：md 渲染 + 作者/日期/阅读时长 + 底部 CTA `Run this playbook on your data`。

### 7.6 集成与开发者 `/integrations`（对标 §9）

- Hero：badge `Integrations`；H1 `Connect ChargeRecover to your stack`；双 CTA `Connect Stripe` / `Read the API docs`。
- 集成卡（状态诚实标注）：Stripe（live）、Resend（live/mock）、Telegram（live Bot API）、WhatsApp Business（roadmap）、Slack（roadmap）、Zapier（roadmap）。
- "How the webhook works" 三步 + 代码卡（Node/Express 示例签名验证）。
- 安全说明：只读 scope、event.id 幂等、org 隔离、数据保留策略。

### 7.7 合作伙伴 `/partners`（对标 §10 赞助商页，内容真实化）

- Hero：badge `Partner program`；H1 `Get paid faster, together`。
- 三类伙伴卡：Bookkeepers/Accountants（代客户管理应收）、Agencies（Stripe 实施）、Consultants（流程咨询）。
- 权益：20% recurring commission（示例，需商务确认）、co-branded audit report、partner directory listing、priority support。
- 申请表单：公司名、网站、客户规模、合作模式（mailto 或后续接入表单服务）。
- FAQ 4 条：谁适合、如何结算、是否需要认证、多久上线。
- **不展示虚假 partner logo。**

### 7.8 法律页 `/privacy` `/terms` `/dpa`

- 统一文章版式（`max-w-3xl prose`），顶部"Last updated"。
- 内容需法务确认；初版可明确标注 `Template — pending legal review`，避免被误认为已生效法律文件。

---
## 8. 后台（Dashboard）对齐设计

> 原则：**结构零改动、功能零改动、server action 零改动**。只换壳、统一组件、补齐状态。

| 区域 | 现状 | 目标 |
|---|---|---|
| 侧栏 | `w-60` 深蓝、7 项、底部语言/邮箱/退出 | 保持结构；Logo 换 Ember 渐变；激活项 `bg-sidebar-active + 左侧 2px primary 指示条`；分组（Workspace / Account） |
| 顶栏 | 无 | 新增 `h-14` 顶栏：面包屑 + 当前组织名 + `⌘K` 搜索（P2）+ 通知铃铛 |
| 页面标题 | `PageHeader`（标题+副标题+操作） | 保持 API；增加 eyebrow（如 `RECOVERY`）与右侧操作间距规范 |
| KPI 卡 | StatCard | 增加 delta（`+12.4% vs last month`）与 7 天 sparkline（可选） |
| 表格 | 通用 Table | 统一行高、hover、斑马纹可选、空态 `EmptyState`、加载 `Skeleton` |
| 状态徽章 | Badge | 统一 success/warning/danger/info 语义；金额 `tabular-nums` |
| 表单 | Input/Select | 统一 focus ring、错误文案位置、必填标记 |
| 图表 | Recharts 三色账龄 | 保留色语义（靛蓝/琥珀/红）；新增 tooltip 与空态 |
| 反馈 | 无统一 toast | 新增 Toast：审批、复制、导出、订阅成功 |
| 引导 | 无 | 首次登录 3 步 checklist（连接 Stripe → 运行催收 → 查看发件箱），可关闭；纯前端状态（localStorage） |

**视觉令牌**：内容区从冷灰 `#f6f7f9` 改为暖纸 `--background`；卡片纯白；侧栏保持深色（与营销页的 Ink 同源）。所有页面截图对比度检查（白字白底回归测试必须保留）。

**新增页面**：`/dashboard/backfill` 已存在但不在导航 —— 评估后放入 Settings 的子入口或 Invoices 的操作区，不新增主导航项（避免侧栏过载）。

---

## 9. i18n 与内容架构

### 9.1 键位规范（对标 §2.4 / §13）

现有 `dict.ts` 是扁平键（`landing.f1t`）。扩展时统一三层：

```
marketing.hero.badge
marketing.hero.title
marketing.features.items.triage.title
pricing.tiers.starter.blurb
docs.nav.gettingStarted
```

- 所有插值使用 `{name}` 占位（现有 `createT` 已支持）。
- `en` / `zh` 必须同键同量；保留现有奇偶测试并扩展为"每个新增页面 key 组必须成对"。
- 文案规范：英文 sentence case、动词开头、避免 "revolutionary/ai-powered" 等空词；中文避免直译腔。

### 9.2 内容文件结构

```
src/content/
├── features.ts        // 6 个功能卡（图标 key + i18n key）
├── faq.ts             // 首页/定价 FAQ
├── pricing.ts         // 从 TIERS 派生，不重复价格
├── playbooks.ts       // 元数据 + md 路径
├── changelog.ts       // 版本条目
├── integrations.ts    // 集成状态（live/roadmap）
public/docs/en|zh/...  // 帮助中心 md
public/playbooks/en|zh/... // 文章 md
```

> 禁止在页面里散落硬编码英文（上一轮审计已修复过 `audit` 页硬编码，必须保持）。

---

## 10. 性能与可访问性预算

### 10.1 性能（对标 §12）

| 指标 | 预算 |
|---|---|
| 营销页 LCP | < 2.0s（本地/4G Fast） |
| CLS | < 0.05 |
| 首屏 JS（gzip） | < 180KB（不含后台） |
| 演示窗 | `next/dynamic ssr:false`，滚动到附近才加载（IntersectionObserver） |
| 图片 | 一律 `next/image`，`loading=lazy`，显式宽高 |
| 动画 | 仅 transform/opacity；`will-change` 限跑马灯/光球 |
| 字体 | 系统栈，零网络字体请求 |
| 第三方 | 零统计脚本；GitHub API 类外部请求一律服务端缓存或省略 |

### 10.2 可访问性（对标 §12）

- 全站 `skip to content` 链接。
- 所有交互元素可见 `focus-visible:ring-3 ring-ring/30`。
- 下拉/抽屉/搜索模态：`role`、`aria-expanded`、Escape 关闭、焦点陷阱与归还。
- Tab 组件 `role=tablist/tab/tabpanel` + 方向键。
- 手风琴用原生 `<details>`（键盘天然可用）。
- `prefers-reduced-motion: reduce` → 关闭入场位移、呼吸光球、数字滚动。
- 颜色对比：正文 ≥ 4.5:1，大字 ≥ 3:1；Badge 软色背景必须配深色文字（沿用语义令牌）。
- 金额与图表提供文本替代（`aria-label` 或表格）。

---

## 11. 实施阶段与工作分解

> 排序原则：先地基（令牌/导航/组件）→ 再首页（转化核心）→ 再内容矩阵（SEO/信任）→ 最后后台与增强。每个阶段结束都必须 `tsc` + `vitest` + 截图验收，且不破坏现有功能。

### Phase 0 · 设计地基（预计 1–2 天）

**改动文件**：
- `src/app/globals.css`：替换为 v3 令牌（§3.2），保留 chart/sidebar 语义与 `color-scheme: light`。
- `src/components/ui/*`：拆分并扩展 Button/Card/Badge + 新增 `Reveal`、`SectionTitle`、`Accordion`、`Tabs`、`Toast`、`EmptyState`、`Skeleton`；保留 `@/components/ui` barrel。
- `src/components/marketing/site-nav.tsx`、`site-footer.tsx`、`marketing-shell.tsx`。
- `src/app/layout.tsx`：metadata 模板、`viewport`、skip link。
- `src/app/not-found.tsx`。
- `middleware.ts`：语言前缀 rewrite + 营销路由语言重定向（§2.2）。

**验收**：现有 8 个页面在无样式破坏下渲染；`tsc`/58 tests 全绿；导航在移动端可用；语言切换保留路径；截图对比无白字白底。

### Phase 1 · 首页与核心转化（预计 3–5 天）

**改动文件**：
- `src/app/page.tsx`：按 §5 重写为 9 个区块。
- `src/components/marketing/demo/*`：DemoWindow + reducer + mock 数据（§6）。
- `src/components/marketing/roi-calculator.tsx`。
- `src/app/pricing/page.tsx`：新页面（§7.1）。
- `src/app/audit/page.tsx` + `audit/report/[token]/page.tsx`：升级（§7.2）。
- i18n：新增 `marketing.*`、`pricing.*`、`demo.*` key（en/zh）。

**验收**：3 个演示场景可交互；ROI 计算器实时更新；定价推荐器正确；Lighthouse Performance ≥ 90（本地）；无 console 错误。

### Phase 2 · 内容矩阵与 SEO（预计 4–6 天）

**改动文件**：
- `src/app/docs/**`、`public/docs/**`（12–16 篇起步）。
- `src/app/playbooks/**`、`src/content/playbooks.ts`、`public/playbooks/**`（10 篇）。
- `src/app/changelog/**`、`src/content/changelog.ts`。
- `src/app/integrations/page.tsx`、`src/app/partners/page.tsx`。
- `src/app/privacy|terms|dpa/page.tsx`。
- `src/app/sitemap.ts`、`src/app/robots.ts`、`src/app/opengraph-image.tsx`、各页 `generateMetadata`。
- 依赖新增：`react-markdown` + `remark-gfm`（仅文档/文章渲染；需在方案批准后安装）。

**验收**：所有公开页 200；sitemap 覆盖全部营销路由；hreflang/canonical 正确；md 缺失时构建失败；移动端文档侧栏可用。

### Phase 3 · 后台对齐与体验增强（预计 2–3 天）

**改动文件**：
- `dashboard/layout.tsx`（顶栏、分组、激活态）。
- `components/ui/*` 在后台页面的类名替换（Overview/Invoices/Approvals/Rules/Outbox/Settings/Billing）。
- 新增 `components/dashboard/onboarding-checklist.tsx`、`empty-state` 接入。

**验收**：7 个后台页面视觉一致；空态/加载态齐全；关键操作有 toast；所有现有功能回归通过（模拟失败 → 催收 → 审批 → 发件箱）。

### Phase 4 · 可选增强（按数据决定）

- 暗色主题（class-based，全量对比度验收）。
- `⌘K` 全局命令面板。
- 真实客户案例/证言（必须获得书面授权）。
- WhatsApp Business 通道（需 Meta 模板审核，另行立项）。
- 博客/RSS/Newsletter。

### 依赖与风险

| 风险 | 影响 | 缓解 |
|---|---|---|
| 重构触碰业务逻辑 | 回归事故 | 只改 JSX/样式；server action、查询、schema 零改动；每阶段跑 58 项测试 + 手动链路 |
| 文案夸大能力 | 合规/信任 | 所有"coming soon"显式标注；不虚构客户/数字 |
| 新增 markdown 依赖 | 包体增大 | 仅文档路由引入；文章正文 RSC 渲染 |
| 语言前缀与认证跳转冲突 | 登录循环 | middleware 白名单排除 `/dashboard`、`/api`、`/audit/report` |
| 暖色改造影响图表可读性 | 数据误读 | chart 令牌保持靛蓝/琥珀/红语义，不随主色变化 |
| 内容生产工作量 | 延期 | Playbooks/Docs 先各上 10–12 篇，后续按搜索数据扩充 |

---
## 12. 核心文案 Deck（EN 为主，ZH 同步）

### 12.1 Hero

| Key | EN | ZH |
|---|---|---|
| `marketing.hero.badge` | `v1.2 · Live on Stripe Connect` | `v1.2 · 已支持 Stripe Connect` |
| `marketing.hero.h1` | `Recover failed payments before they become bad debt.` | `在失败付款变成坏账之前，把它们收回来。` |
| `marketing.hero.sub` | `ChargeRecover connects to Stripe, classifies every decline, and runs approval-first follow-ups across email and Telegram. You stay in control — we keep the cash moving.` | `ChargeRecover 连接 Stripe，自动归类每一笔失败付款，并通过邮件与 Telegram 运行"先审批、后发送"的催收流程。控制权在你，回款节奏交给我们。` |
| `marketing.hero.ctaPrimary` | `Run a free health check` | `免费健康检查` |
| `marketing.hero.ctaSecondary` | `See how it works` | `看看怎么运作` |
| `marketing.hero.trust` | `Read-only Stripe access · No card required · Live in 5 minutes` | `Stripe 只读授权 · 无需信用卡 · 5 分钟上线` |

### 12.2 六功能卡

| # | 标题 EN | 描述 EN |
|---|---|---|
| 1 | `Declines, decoded` | `Soft declines, expired cards, hard declines, and unpaid invoices are classified automatically — each with a recommended next action.` |
| 2 | `Cadences that fit the reason` | `Day 0 / 7 / 14 / 30 sequences by failure type and aging, not one generic template for every customer.` |
| 3 | `Approval-first automation` | `Nothing sends until you approve it. Review, skip, or hold every message — then delegate by category once you trust it.` |
| 4 | `One queue, every channel` | `Email and Telegram follow-ups land in one outbox, with delivery status and a full audit trail.` |
| 5 | `Attribution you can defend` | `See exactly what Stripe's automatic retries recovered versus what your follow-up recovered.` |
| 6 | `Audit-ready by default` | `A free AR health check, aging breakdown, shareable report, and CSV export — no spreadsheet archaeology.` |

### 12.3 安全区

- H2: `Read-only by design. Auditable by default.`
- 三条：
  - `Read-only Stripe Connect` — `We read invoices and failure events. We cannot charge, refund, or move money.`
  - `Idempotent webhooks` — `Every event is deduplicated by event.id, so a retry never triggers a duplicate follow-up.`
  - `Org-level isolation` — `Every query is scoped to your organization. No shared caches, no cross-tenant reads.`

### 12.4 FAQ（EN 原文）

1. **Does ChargeRecover move money?** — `No. We connect with read-only Stripe access. ChargeRecover never initiates a charge, refund, or payout.`
2. **What Stripe permissions do you need?** — `Read access to invoices, payment intents, customers, and failure events. Nothing that can modify your account.`
3. **Will messages send without my approval?** — `By default, no. Every follow-up waits in your approval queue. Gradual auto-send is opt-in per failure category.`
4. **Which channels are supported today?** — `Email (Resend) and Telegram notifications. WhatsApp Business and Slack are on the roadmap.`
5. **What happens after the 14-day trial?** — `Your dashboard becomes read-only until you pick a plan. Nothing is deleted, and you can export at any time.`
6. **Is my data isolated from other customers?** — `Yes. Every invoice, rule, and message is scoped to your organization at the query level.`

### 12.5 结尾 CTA

- H2: `Find out what your failed payments are costing you.` / `Then get them back.`
- 按钮：`Run a free health check` / `See pricing`
- 注：`No card required · Read-only Stripe access`

### 12.6 定价页 Hero

- H1: `Pricing that scales with your receivables`
- 副题: `Start with a 14-day full-access trial. Upgrade when the recovered cash pays for itself — usually in the first month.`
- 推荐器标签: `Your monthly invoiced volume`

---

## 13. 验收清单（逐项打勾）

### 13.1 视觉

- [ ] 全站无"浅底浅字"（自动截图检测 + 人工目检，含系统深色模式模拟）。
- [ ] 营销页与后台共用同一套语义令牌，无孤立硬编码色值。
- [ ] 桌面 1440 / 平板 768 / 手机 390 三档截图均无横向滚动。
- [ ] 每个区块有明确层级（eyebrow → H2 → 副题 → 内容），不出现同级标题连排。
- [ ] hover/focus/active 三态完整；禁用态可见。

### 13.2 交互

- [ ] 导航滚动后毛玻璃；移动端抽屉可开合、Escape 关闭。
- [ ] 语言切换保留当前路径与 query；刷新后保持。
- [ ] 演示窗 3 场景切换、选择行、批准/跳过、toast、KPI 更新全部可用。
- [ ] ROI 滑块实时更新且不抖动。
- [ ] 定价推荐器随输入切换高亮。
- [ ] FAQ 手风琴可用键盘操作。
- [ ] 所有复制动作有 toast 反馈。

### 13.3 功能回归（不得破坏）

- [ ] demo 登录 → Overview 无只读横幅。
- [ ] 注册 → 新组织 → 空数据隔离。
- [ ] 模拟失败 → 运行催收 → 审批 → 发件箱。
- [ ] 免费审计匿名生成报告。
- [ ] 退订链接 GET 确认页 → POST 生效。
- [ ] Billing 页面未登录 307。
- [ ] `pnpm exec tsc --noEmit` 零错误；`pnpm test` 全绿。

### 13.4 SEO / 性能

- [ ] 每个公开页有独立 title/description/canonical/hreflang。
- [ ] sitemap 覆盖所有公开路由，dashboard/api 禁止索引。
- [ ] 首页 JSON-LD 校验通过（Rich Results Test）。
- [ ] Lighthouse Performance ≥ 90、Accessibility ≥ 95、Best Practices ≥ 95、SEO ≥ 95（本地构建）。
- [ ] 演示窗不进入首屏关键 JS 路径（dynamic import）。

---

## 14. 需你拍板的 5 个决策

| # | 决策 | 推荐 | 备选 |
|---|---|---|---|
| 1 | 是否从靛蓝改为「暖纸 + Ember 橙」 | **是**（差异化、贴合回款/紧迫语义） | 保留靛蓝，仅借布局 |
| 2 | 是否做暗色主题 | **Phase 4 再做**（先保证单一浅色零缺陷） | 与 Phase 0 同步做 |
| 3 | 是否引入 `react-markdown` | **是，仅 Phase 2 文档用** | 文档写成 TSX（不可维护） |
| 4 | Playbooks/Docs 首批内容量 | **Docs 12 篇 + Playbooks 10 篇** | 先各 5 篇试水 |
| 5 | 是否上线 Partner 计划页 | **是（真实申请入口，不展示假 logo）** | 暂缓 |

---

## 15. CC Switch 区块 → ChargeRecover 映射总表

| CC Switch 区块（报告章节） | ChargeRecover 对应 | 改造要点 |
|---|---|---|
| 顶部导航（§3.1） | 营销站全局导航 | 6 链接 + 语言 + 登录 + Start free；滚动毛玻璃 |
| 页脚（§3.2） | 全局页脚 | 5 列；产品/资源/公司/法律 |
| SEO 引擎（§3.3） | 全站 metadata | per-route + JSON-LD + sitemap + hreflang |
| 404（§3.4） | `not-found.tsx` | 居中卡片 + 双 CTA |
| Hero（§4.1） | 首页 Hero | 徽章→H1→副题→双 CTA→信任注 + 右侧演示窗 |
| 赞助商条（§4.2） | 集成信任条 | Stripe/Resend/Telegram/WhatsApp(soon) |
| 功能区（§4.3） | 六功能卡 | 4 指标 + 3×2 网格 + hover 光斑 |
| 交互演示（§4.4） | 恢复工作台 Demo | 3 场景 + 缩放窗 + 状态机 |
| 技术区（§4.5） | 安全/技术区 | 深色 webhook 代码窗 + 3 特性 |
| 用户评价（§4.6） | ROI 计算器 | 诚实替代，不编造证言 |
| FAQ（§4.7） | 首页 + 定价 FAQ | 原生 details 手风琴 |
| CTA（§4.8） | 结尾 CTA | 渐变 + 光球 + 双按钮 |
| 下载页（§5） | **定价页** | 套餐推荐器（对标平台检测）+ 对比表 |
| 文档页（§6） | 帮助中心 | 三段式 + 搜索 + TOC |
| 更新日志（§7） | Changelog | 时间线 + 深链 + FAB |
| 攻略（§8） | Playbooks | 分类筛选 + 卡片 + 详情 |
| 站长接入（§9） | Integrations | 集成状态 + webhook 示例 |
| 赞助商（§10） | Partners | 三类伙伴 + 真实申请入口 |
| 深链接生成器（§11） | 免费健康检查 | 免费工具 → 报告 → 转化 |
| 性能/可访问性（§12） | 全站 | 预算表 + 验收清单 |
| 移植指南（§13） | 本方案 §11 | 分阶段执行 |

---

## 16. 最终判断

ChargeRecover 不需要"再换一套颜色"，而是需要**把 CC Switch 的站点结构完整搬过来，再用自己的产品事实重新填充**：

1. **首页从 1 屏变成 6–7 屏的商业叙事**：Hero 讲价值 → 功能讲能力 → 演示讲真实 → 安全讲信任 → ROI 讲钱 → FAQ 讲顾虑 → CTA 讲行动。
2. **从"一个页面"变成"一个站点"**：定价、审计、文档、Playbooks、Changelog、集成、伙伴、法律，构成完整的获客与信任闭环。
3. **每一项交互都服务于转化**：演示窗降低理解成本，ROI 计算器降低决策成本，免费审计降低试用门槛，定价推荐器降低选择成本。
4. **所有内容必须诚实**：没有客户就说"早期访问"，没有的功能就标 "coming soon"，没有数据就不编数字。这是 B2B 金融产品与玩具站的根本区别。

> 建议执行顺序：**Phase 0 → Phase 1 验收后再继续**。首页与审计页完成即可获得 80% 的商业观感提升；Phase 2 是长期 SEO 资产，不应阻塞首屏改版。
