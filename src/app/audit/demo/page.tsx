import Link from "next/link";
import type { Metadata } from "next";
import { getLang } from "@/i18n";
import { ReceivablesDemo } from "./demo";

export const metadata: Metadata = {
  title: "Receivables Workbench Demo",
  description: "Explore sample Stripe receivables, payment promises, disputes and external payment review in Oweline.",
  alternates: { canonical: "/audit/demo" },
};

export default async function ReceivablesDemoPage() {
  const zh = await getLang() === "zh";
  return (
    <main id="main-content" className="mx-auto max-w-5xl space-y-5 px-5 py-12 sm:py-16">
      <Link href="/" className="inline-block text-sm font-semibold text-muted-foreground hover:text-foreground">{zh ? "返回 Oweline 首页" : "Back to Oweline"}</Link>
      <p className="text-sm font-semibold text-muted-foreground">{zh ? "演示数据 · Sample Data" : "Sample Data"}</p>
      <h1 className="text-3xl font-semibold">{zh ? "应收工作台演示" : "Receivables workbench demo"}</h1>
      <p className="text-sm leading-6 text-muted-foreground">{zh ? "演示仅使用示例数据。操作不会连接 Stripe 或向客户发送邮件。" : "Explore sample cases without connecting Stripe or sending customer email."}</p>
      <div className="overflow-hidden rounded-xl border border-border bg-card"><ReceivablesDemo zh={zh} /></div>
      <section className="space-y-2 rounded-lg border p-4">
        <h2 className="text-lg font-semibold">{zh ? "每周健康报告示例" : "Sample weekly health report"}</h2>
        <p>{zh ? "到期任务 2 项，其中 1 项关联今日到期的付款承诺。" : "Two follow-up tasks are due, including a payment promise due today."}</p>
        <p>{zh ? "1 笔账款需要客户完成付款认证，Stripe 同步正常。" : "One invoice needs customer authentication. Stripe sync is current."}</p>
      </section>
      <nav className="flex flex-wrap gap-4 text-sm text-primary underline">
        <Link href="/signup">{zh ? "创建账户" : "Create an account"}</Link>
        <Link href="/audit/report/demo">{zh ? "查看演示健康报告" : "See the sample health report"}</Link>
      </nav>
    </main>
  );
}
