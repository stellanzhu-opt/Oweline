import { notFound, redirect } from "next/navigation";
import { getReadyDb } from "@/db";
import { isInvoiceOwnedByOrg, requireOrg } from "@/lib/org";
import { validId } from "@/lib/receivables/workbench";
import { getRecoveryLink } from "@/lib/stripe/recovery-links";

export default async function RecoveryPage({ params }: { params: Promise<{ invoiceId: string }> }) {
  await getReadyDb();
  const { org } = await requireOrg();
  const { invoiceId } = await params;
  if (!validId(invoiceId) || !await isInvoiceOwnedByOrg(invoiceId, org.id)) notFound();
  const link = await getRecoveryLink(org.id, invoiceId);
  if (link && link.kind !== "billing_contact") {
    const { recordReceivablesEvent } = await import("@/lib/receivables-telemetry");
    await recordReceivablesEvent({ event: "recovery_link_opened", orgId: org.id });
    redirect(link.url);
  }
  return (
    <section className="space-y-3">
      <h1 className="text-xl font-semibold">Payment options · 付款入口</h1>
      {link ? <a href={link.url} className="underline">Contact billing · 联系财务团队</a>
        : <p>No verified payment link is available. · 暂无经验证的付款入口。</p>}
      <a href="/dashboard/invoices" className="block underline">Invoices · 返回发票</a>
    </section>
  );
}
