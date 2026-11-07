import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { SiteNav } from "@/components/site-nav";
import { SiteFooter } from "@/components/site-footer";
import { Badge, Card } from "@/components/ui";
import { getLang } from "@/i18n";
import { LEGAL_DOCS, LEGAL_KINDS } from "@/content/legal";
import { LEGAL_DOC_VERSION, LEGAL_SET_VERSION } from "@/lib/legal/version";

export const metadata: Metadata = {
  title: "Legal documents",
  alternates: { canonical: "/legal", languages: { en: "/legal", "zh-CN": "/legal" } },
};

export default async function LegalOverviewPage() {
  const lang = await getLang();
  const zh = lang === "zh";
  const entries = LEGAL_KINDS.map((kind) => ({ kind, doc: LEGAL_DOCS[kind][lang] }));

  return (
    <div className="min-h-screen bg-background">
      <SiteNav lang={lang} />
      <main id="main-content" className="pb-20 pt-32 md:pt-40">
        <article className="mx-auto max-w-3xl px-5 md:px-8">
          <Badge variant="outline">{LEGAL_DOC_VERSION}</Badge>
          <h1 className="mt-5 text-4xl font-bold tracking-[-0.035em] md:text-5xl">
            {zh ? "法律文档" : "Legal documents"}
          </h1>
          <p className="mt-5 text-lg leading-8 text-muted-foreground">
            {zh
              ? "以下五份文档共同构成你与 Oweline 之间的完整协议。服务条款为合同主文档，其余文档按其中载明的优先级顺序适用。"
              : "The five documents below form the complete agreement between you and Oweline. The Terms of Service is the master contract; the remaining documents apply in the order of precedence defined within them."}
          </p>

          <div className="mt-10 space-y-3">
            {entries.map(({ kind, doc }) => (
              <Link key={kind} href={`/${kind}`} className="block">
                <Card className="flex items-center justify-between gap-4 p-5 transition-colors hover:border-primary/40">
                  <div>
                    <p className="font-semibold">{doc.title}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{doc.intro.slice(0, 140)}…</p>
                    <p className="mt-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground/70">
                      {zh ? "最后更新" : "Last updated"} · {doc.updated}
                    </p>
                  </div>
                  <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
                </Card>
              </Link>
            ))}
          </div>

          <Card className="mt-10 p-6">
            <h2 className="text-lg font-bold">{zh ? "文档版本" : "Document version"}</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {zh
                ? `当前生效的文档集合版本为 ${LEGAL_SET_VERSION}。每份文档的接受与知悉记录按版本单独保存，各版本的完整内容始终公开可查。`
                : `The current legal set version is ${LEGAL_SET_VERSION}. Records of which document versions you accepted or acknowledged are stored per version; the full text of every version remains publicly available.`}
            </p>
            <h3 className="mt-6 text-sm font-bold uppercase tracking-[0.16em] text-muted-foreground">
              {zh ? "子处理者" : "Sub-processors"}
            </h3>
            <ul className="mt-3 space-y-1.5 text-sm text-muted-foreground">
              <li>Resend ({zh ? "邮件发送" : "email delivery"})</li>
              <li>Creem ({zh ? "支付与商户记录" : "payments and merchant of record"})</li>
              <li>Cloudflare Turnstile ({zh ? "机器人防护" : "bot protection"})</li>
              <li>{zh ? "Telegram / Slack（仅在你主动配置通知渠道后）" : "Telegram / Slack (only after you configure a notification channel)"}</li>
            </ul>
            <p className="mt-4 text-xs leading-5 text-muted-foreground/80">
              {zh
                ? "完整的数据处理角色、跨境传输机制与安全措施见隐私政策与数据处理协议。"
                : "Full processing roles, cross-border transfer mechanisms and security measures are described in the Privacy Policy and the Data Processing Addendum."}
            </p>
          </Card>
        </article>
      </main>
      <SiteFooter lang={lang} />
    </div>
  );
}
