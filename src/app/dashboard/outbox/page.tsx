import { redirect } from "next/navigation";
import { getReadyDb, db } from "@/db";
import { emailOutbox } from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { getSessionOrg } from "@/lib/org";
import { Card, CardContent, CardHeader, CardTitle, Table, Th, Td, Badge } from "@/components/ui";
import { getLang, createT } from "@/i18n";

export const dynamic = "force-dynamic";

export default async function OutboxPage() {
  await getReadyDb();
  const lang = await getLang();
  const t = createT(lang);
  const so = await getSessionOrg();
  if (!so) redirect("/login");
  const rows = await db.select().from(emailOutbox).where(eq(emailOutbox.orgId, so.org.id)).orderBy(desc(emailOutbox.createdAt)).limit(100);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("ob.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("ob.sub")}</p>
      </div>

      <Card>
        <CardHeader><CardTitle>{t("ob.count", { count: rows.length })}</CardTitle></CardHeader>
        <CardContent>
          <Table>
            <thead>
              <tr><Th>{t("ob.thTo")}</Th><Th>{t("ob.thSubject")}</Th><Th>{t("ob.thSent")}</Th><Th>{t("ob.thStatus")}</Th><Th>{t("ob.thPreview")}</Th></tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id}>
                  <Td>{m.toEmail}</Td>
                  <Td className="max-w-xs truncate font-medium">{m.subject}</Td>
                  <Td className="text-muted-foreground">{new Date(m.createdAt).toLocaleString()}</Td>
                  <Td><Badge variant="success">{t("status.sent")}</Badge></Td>
                  <Td>
                    <details>
                      <summary className="cursor-pointer text-xs text-primary hover:underline">{t("ob.view")}</summary>
                      <div
                        className="mt-2 max-h-96 w-[36rem] max-w-full overflow-y-auto rounded border border-border bg-white p-3 text-sm"
                        dangerouslySetInnerHTML={{ __html: m.html }}
                      />
                    </details>
                  </Td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr><Td colSpan={5} className="text-muted-foreground">{t("ob.empty")}</Td></tr>
              )}
            </tbody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

