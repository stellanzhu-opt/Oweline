import Link from "next/link";
import { runAuditAction } from "@/app/actions";
import { getReadyDb } from "@/db";
import { getDemoOrg } from "@/lib/audit";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui";
import { LanguageToggle } from "@/components/language-toggle";
import { getLang, createT } from "@/i18n";

export const dynamic = "force-dynamic";

export default async function AuditPage() {
  await getReadyDb();
  const org = await getDemoOrg();
  const lang = await getLang();
  const t = createT(lang);
  return (
    <main className="relative mx-auto max-w-2xl px-6 py-16">
      <div className="absolute right-6 top-6"><LanguageToggle current={lang} /></div>
      <Link href="/" className="text-sm text-gray-500 hover:text-gray-700">{t("common.back")}</Link>
      <h1 className="mt-4 text-3xl font-bold tracking-tight">{t("audit.title")}</h1>
      <p className="mt-3 text-gray-600">{t("audit.p")}</p>
      <Card className="mt-8">
        <CardHeader>
          <CardTitle>{t("audit.cardTitle")}</CardTitle>
          <CardDescription>{org ? t("audit.descReady") : t("audit.descInit")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form action={runAuditAction}>
            <Button type="submit" size="lg" disabled={!org}>{t("audit.submit")}</Button>
          </form>
          <ul className="mt-5 space-y-1.5 text-sm text-gray-600">
            <li>{t("audit.b1")}</li>
            <li>{t("audit.b2")}</li>
            <li>{t("audit.b3")}</li>
          </ul>
        </CardContent>
      </Card>
    </main>
  );
}
