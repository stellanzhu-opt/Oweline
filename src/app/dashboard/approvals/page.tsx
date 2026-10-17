import { getReadyDb, db } from "@/db";
import { dunningEvents, dunningRules, invoices, customers } from "@/db/schema";
import { eq, inArray, desc } from "drizzle-orm";
import { formatUsd, daysBetween } from "@/lib/utils";
import { approveEventAction, skipEventAction } from "@/app/actions";
import { Card, CardContent, CardHeader, CardTitle, Table, Th, Td, Badge, Button } from "@/components/ui";

export const dynamic = "force-dynamic";

const TONE_BADGE: Record<string, "info" | "warning" | "danger"> = {
  friendly: "info",
  firm: "warning",
  final: "danger",
};

export default async function ApprovalsPage() {
  await getReadyDb();

  const rows = await db
    .select({ ev: dunningEvents, rule: dunningRules, inv: invoices, cust: customers })
    .from(dunningEvents)
    .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
    .innerJoin(invoices, eq(invoices.id, dunningEvents.invoiceId))
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .where(inArray(dunningEvents.status, ["awaiting_approval", "pending"]))
    .orderBy(desc(dunningEvents.scheduledAt))
    .limit(50);

  const awaiting = rows.filter((r) => r.ev.status === "awaiting_approval").length;
  const queued = rows.filter((r) => r.ev.status === "pending").length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Approvals</h1>
        <p className="text-sm text-gray-500">
          Review every dunning email before it goes out. {awaiting} awaiting approval · {queued} queued for auto-send.
        </p>
      </div>

      <Card>
        <CardHeader><CardTitle>Queue ({rows.length})</CardTitle></CardHeader>
        <CardContent>
          <Table>
            <thead>
              <tr>
                <Th>Customer</Th><Th>Invoice</Th><Th>Rule</Th><Th>Tone</Th><Th>Overdue</Th><Th>Status</Th><Th className="text-right">Action</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ ev, rule, inv, cust }) => {
                const over = Math.max(0, daysBetween(new Date(), inv.dueDate));
                return (
                  <tr key={ev.id}>
                    <Td>
                      <span className="font-medium">{cust.name ?? "—"}</span>
                      <span className="block text-xs text-gray-400">{cust.email}</span>
                    </Td>
                    <Td className="text-gray-500">{formatUsd(inv.amountDue)}</Td>
                    <Td className="text-xs text-gray-500">
                      {rule.category.replace("_", " ")} · Day {rule.offsetDays}
                    </Td>
                    <Td><Badge variant={TONE_BADGE[rule.tone] ?? "muted"}>{rule.tone}</Badge></Td>
                    <Td>{over}d</Td>
                    <Td>
                      <Badge variant={ev.status === "awaiting_approval" ? "warning" : "info"}>
                        {ev.status.replace("_", " ")}
                      </Badge>
                    </Td>
                    <Td>
                      <div className="flex justify-end gap-2">
                        <form action={approveEventAction}>
                          <input type="hidden" name="eventId" value={ev.id} />
                          <Button variant="success" size="sm" type="submit">Approve &amp; send</Button>
                        </form>
                        <form action={skipEventAction}>
                          <input type="hidden" name="eventId" value={ev.id} />
                          <Button variant="ghost" size="sm" type="submit">Skip</Button>
                        </form>
                      </div>
                    </Td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <Td colSpan={7} className="text-gray-400">
                    Queue is empty. Run the dunning cycle from Overview, or simulate a payment failure to generate events.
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
