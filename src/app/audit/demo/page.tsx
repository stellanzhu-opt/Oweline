import Link from "next/link";
import { getLang } from "@/i18n";
import { ReceivablesDemo } from "./demo";

export default async function ReceivablesDemoPage() {
  const zh = await getLang() === "zh";
  return (
    <main className="mx-auto max-w-5xl space-y-5 px-5 py-16">
      <p className="text-sm font-semibold text-muted-foreground">{zh ? "演示数据 · Sample Data" : "Sample Data"}</p>
      <h1 className="text-3xl font-semibold">{zh ? "应收工作台演示" : "Receivables workbench demo"}</h1>
      <ReceivablesDemo zh={zh} />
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
