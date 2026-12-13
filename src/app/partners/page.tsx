import type { Metadata } from "next";
import { ArrowUpRight, BadgeDollarSign, Building2, CheckCircle2, Handshake, Megaphone, Users } from "lucide-react";
import { SiteNav } from "@/components/site-nav";
import { SiteFooter } from "@/components/site-footer";
import { Badge, Button, Card } from "@/components/ui";
import { getLang } from "@/i18n";

export const metadata: Metadata = { title: "Partners", description: "Partner inquiries for bookkeepers, Stripe agencies and consultants who help B2B teams manage receivables.", alternates: { canonical: "/partners" } };

const PARTNER_ICONS = [Building2, Megaphone, Users];
const PARTNER_COPY = {
  en: {
    badge: "Partner program",
    title: "Get paid faster, together",
    description: "Bring a disciplined recovery workflow to the clients you already advise. Partners get a dedicated audit experience, referral economics and priority support.",
    apply: "Apply to partner",
    cardTitle: "Built for three kinds of partners",
    types: [
      { title: "Bookkeepers & accountants", description: "Manage receivables across client organizations without mixing data or rebuilding reports.", benefit: "Client-ready recovery reports" },
      { title: "Stripe agencies", description: "Add a recovery layer to the Stripe implementations you already deploy.", benefit: "Implementation-friendly workflow" },
      { title: "Revenue consultants", description: "Turn collection process design into a repeatable client engagement.", benefit: "Cadence and approval playbooks" },
    ],
    benefitsTitle: "What the program includes",
    benefits: ["20% recurring referral commission (commercial terms confirmed before launch)", "Co-branded audit reports for prospective clients", "Partner directory listing after first activated client", "Priority implementation and support channel"],
    formTitle: "Start a conversation",
    formText: "Tell us who you serve and how you support receivables today. We will reply with the current program terms and a short fit assessment.",
    fields: ["Company", "Website", "Client volume", "Partnership model"],
    note: "No partner logos are shown until a real, approved partner exists.",
  },
  zh: {
    badge: "合作伙伴计划",
    title: "一起让客户更快回款",
    description: "把你正在服务的客户带入一套规范的回款流程。合作伙伴可获得专属审计体验、推荐收益与优先支持。",
    apply: "申请合作",
    cardTitle: "面向三类合作伙伴",
    types: [
      { title: "记账与会计公司", description: "跨客户组织管理应收，不混淆数据，也无需重建报表。", benefit: "可直接交付客户的回款报告" },
      { title: "Stripe 实施机构", description: "在现有 Stripe 实施项目中增加一层回款能力。", benefit: "适合实施交付的流程" },
      { title: "收入流程顾问", description: "把催收流程设计变成可重复的客户服务。", benefit: "节奏与审批方法库" },
    ],
    benefitsTitle: "计划包含什么",
    benefits: ["20% 持续性推荐佣金（上线前确认正式商务条款）", "面向潜在客户的联合品牌审计报告", "首个客户激活后加入合作伙伴目录", "优先实施与支持通道"],
    formTitle: "开始沟通",
    formText: "告诉我们你服务哪些客户，以及目前如何支持应收管理。我们会回复当前计划条款与简短适配评估。",
    fields: ["公司", "网站", "客户规模", "合作模式"],
    note: "在出现真实且已获批的合作伙伴之前，页面不展示任何伙伴 Logo。",
  },
} as const;

export default async function PartnersPage() {
  const lang = await getLang();
  const copy = PARTNER_COPY[lang];
  return (
    <div className="min-h-screen bg-background">
      <SiteNav lang={lang} />
      <main id="main-content" className="pb-20 pt-32 md:pt-40">
        <section className="mx-auto max-w-[1200px] px-5 md:px-8">
          <Badge variant="softPrimary"><Handshake className="size-3" />{copy.badge}</Badge>
          <h1 className="mt-5 max-w-3xl text-balance text-4xl font-bold tracking-[-0.035em] md:text-6xl">{copy.title}</h1>
          <p className="mt-5 max-w-2xl text-base leading-7 text-muted-foreground md:text-lg">{copy.description}</p>
          <a href="mailto:support@oweline.com?subject=Oweline%20partner%20program" className="mt-7 inline-block"><Button>{copy.apply}<ArrowUpRight /></Button></a>
          <div className="mt-12 grid gap-5 lg:grid-cols-3">
            {copy.types.map((type, index) => { const Icon = PARTNER_ICONS[index]; return (
              <Card key={type.title} className="p-6"><span className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><Icon className="size-5" /></span><h2 className="mt-5 text-lg font-bold">{type.title}</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">{type.description}</p><p className="mt-5 border-t border-border pt-4 text-xs font-semibold text-primary">{type.benefit}</p></Card>
            ); })}
          </div>
          <div className="mt-16 grid gap-6 lg:grid-cols-2">
            <Card className="p-6 md:p-8"><BadgeDollarSign className="size-6 text-primary" /><h2 className="mt-5 text-2xl font-bold">{copy.benefitsTitle}</h2><ul className="mt-5 space-y-3">{copy.benefits.map((benefit) => <li key={benefit} className="flex items-start gap-2 text-sm leading-6 text-muted-foreground"><CheckCircle2 className="mt-1 size-4 shrink-0 text-success" />{benefit}</li>)}</ul><p className="mt-6 rounded-xl border border-warning/20 bg-warning/5 p-3 text-xs leading-5 text-muted-foreground">{copy.note}</p></Card>
            <Card className="p-6 md:p-8"><h2 className="text-2xl font-bold">{copy.formTitle}</h2><p className="mt-3 text-sm leading-6 text-muted-foreground">{copy.formText}</p><div className="mt-6 grid grid-cols-2 gap-3">{copy.fields.map((field) => <div key={field} className="rounded-lg border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">{field}</div>)}</div><a href="mailto:support@oweline.com?subject=Oweline%20partner%20application" className="mt-6 block"><Button className="w-full">{copy.apply}<ArrowUpRight /></Button></a></Card>
          </div>
        </section>
      </main>
      <SiteFooter lang={lang} />
    </div>
  );
}
