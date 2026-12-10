import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { recoveryLinks } from "@/db/schema";
import { requireOrg } from "@/lib/org";
import { registerMerchantLink, verifyMerchantLink } from "@/lib/stripe/merchant-recovery-links";
import { recoveryCredentialFingerprint } from "@/lib/stripe/recovery-links";

export default async function RecoverySettings({ searchParams }: {
  searchParams: Promise<{ connection?: string; result?: string }>;
}) {
  const { connection, result } = await searchParams;
  const { conns } = await requireOrg();
  const selected = conns.find((item) => item.id === connection && item.status === "active");
  if (!selected) notFound();
  const id = selected.id;
  const links = await db.select().from(recoveryLinks).where(eq(recoveryLinks.connectionId, id));

  async function save(form: FormData) {
    "use server";
    const { org: current } = await requireOrg();
    const kind = form.get("kind");
    if (kind !== "portal" && kind !== "billing") return;
    const operation = form.get("operation");
    let success;
    if (operation === "remove") {
      const { conns: currentConnections } = await requireOrg();
      if (!currentConnections.some((connection) => connection.id === id)) notFound();
      await db.delete(recoveryLinks).where(and(eq(recoveryLinks.connectionId, id), eq(recoveryLinks.kind, kind)));
      success = true;
    } else {
      success = operation === "verify"
        ? await verifyMerchantLink(current.id, id, kind)
        : await registerMerchantLink(current.id, id, kind, String(form.get("url") ?? ""));
    }
    redirect(`/dashboard/settings/connections/recovery?connection=${id}&result=${success ? "ok" : "error"}`);
  }

  return <section className="space-y-5">
    <h1 className="text-xl font-semibold">付款入口设置</h1>
    {result === "error" && <p role="alert">无法保存或验证。请检查地址、DNS 记录或 Stripe 只读权限。</p>}
    {(["portal", "billing"] as const).map((kind) => {
      const link = links.find((item) => item.kind === kind);
      const verified = link?.verifiedAt && link.credentialFingerprint === recoveryCredentialFingerprint(selected)
        && link.verifiedAt.getTime() + 30 * 86_400_000 > Date.now();
      return <form key={kind} action={save} className="space-y-2">
        <input name="kind" type="hidden" value={kind} />
        <label className="block">
          {kind === "portal" ? "Stripe Portal 登录页" : "商户 Billing 页面"}
          <input className="block w-full rounded border bg-background p-2" name="url" type="url" defaultValue={link?.url} />
        </label>
        <p>{verified ? "已验证" : "待验证"}</p>
        {link?.challenge && <p>请为 <code>{`_oweline-billing.${new URL(link.url).hostname}`}</code> 添加 TXT 记录 <code>{`oweline-billing=${link.challenge}`}</code>。</p>}
        <button className="mr-3 underline" name="operation" value="save">保存地址</button>
        {link && <><button className="mr-3 underline" name="operation" value="verify">验证</button>
          <button className="underline" name="operation" value="remove">移除</button></>}
      </form>;
    })}
  </section>;
}
