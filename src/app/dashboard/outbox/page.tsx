import { getReadyDb, db } from "@/db";
import { emailOutbox } from "@/db/schema";
import { desc } from "drizzle-orm";
import { Card, CardContent, CardHeader, CardTitle, Table, Th, Td, Badge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function OutboxPage() {
  await getReadyDb();
  const rows = await db.select().from(emailOutbox).orderBy(desc(emailOutbox.createdAt)).limit(100);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Email outbox</h1>
        <p className="text-sm text-gray-500">
          Mock mailer: every message the dunning engine produced is captured here instead of being sent.
        </p>
      </div>

      <Card>
        <CardHeader><CardTitle>{rows.length} message(s)</CardTitle></CardHeader>
        <CardContent>
          <Table>
            <thead>
              <tr><Th>To</Th><Th>Subject</Th><Th>Sent at</Th><Th>Status</Th><Th>Preview</Th></tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id}>
                  <Td>{m.toEmail}</Td>
                  <Td className="max-w-xs truncate font-medium">{m.subject}</Td>
                  <Td className="text-gray-500">{new Date(m.createdAt).toLocaleString()}</Td>
                  <Td><Badge variant="success">{m.status}</Badge></Td>
                  <Td>
                    <details>
                      <summary className="cursor-pointer text-xs text-indigo-600 hover:underline">View</summary>
                      <div
                        className="mt-2 max-h-96 w-[36rem] max-w-full overflow-y-auto rounded border border-gray-200 bg-white p-3 text-sm"
                        dangerouslySetInnerHTML={{ __html: m.html }}
                      />
                    </details>
                  </Td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <Td colSpan={5} className="text-gray-400">
                    Outbox is empty. Run a dunning cycle (Overview → Run dunning cycle) and approved/queued emails land here.
                  </Td>
                </tr>
              )}
            </tbody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
