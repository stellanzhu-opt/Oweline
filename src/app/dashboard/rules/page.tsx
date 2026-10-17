import { getReadyDb, db } from "@/db";
import { dunningRules } from "@/db/schema";
import { eq, asc } from "drizzle-orm";
import { saveRulesAction } from "@/app/actions";
import { Card, CardContent, CardHeader, CardTitle, Button, Select, Input, Label } from "@/components/ui";

export const dynamic = "force-dynamic";

const CATEGORY_LABEL: Record<string, string> = {
  invoice_unpaid: "Invoice unpaid (no card charge)",
  soft: "Soft decline (retryable)",
  expired: "Expired card",
  hard: "Hard decline (do not retry)",
};

export default async function RulesPage() {
  await getReadyDb();
  const rules = await db.select().from(dunningRules).orderBy(asc(dunningRules.category), asc(dunningRules.offsetDays));

  const byCategory = new Map<string, typeof rules>();
  for (const r of rules) {
    const list = byCategory.get(r.category) ?? [];
    list.push(r);
    byCategory.set(r.category, list);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Dunning rules</h1>
        <p className="text-sm text-gray-500">
          Configure when each follow-up fires, its tone, recipients, and whether it needs manual approval.
        </p>
      </div>

      <form action={saveRulesAction} className="space-y-6">
        {[...byCategory.entries()].map(([category, list]) => (
          <Card key={category}>
            <CardHeader>
              <CardTitle>{CATEGORY_LABEL[category] ?? category}</CardTitle>
              <p className="text-xs text-gray-500">Fires {list.length} time(s) per invoice</p>
            </CardHeader>
            <CardContent className="space-y-4">
              {list.map((r) => (
                <div key={r.id} className="grid items-end gap-3 rounded-lg border border-gray-100 bg-gray-50/50 p-4 sm:grid-cols-2 lg:grid-cols-5">
                  <div>
                    <Label>Trigger</Label>
                    <p className="mt-1 text-sm font-semibold text-gray-800">Day {r.offsetDays}</p>
                  </div>
                  <div>
                    <Label>Tone</Label>
                    <Select name={`rule_${r.id}_tone`} defaultValue={r.tone} className="mt-1">
                      <option value="friendly">Friendly</option>
                      <option value="firm">Firm</option>
                      <option value="final">Final notice</option>
                    </Select>
                  </div>
                  <div>
                    <Label>Recipients (comma-separated)</Label>
                    <Input
                      name={`rule_${r.id}_recipients`}
                      defaultValue={r.recipients.join(", ")}
                      className="mt-1"
                      placeholder="billing, owner"
                    />
                  </div>
                  <div className="flex flex-col gap-2 pt-1">
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name={`rule_${r.id}_enabled`} defaultChecked={r.enabled} className="h-4 w-4 rounded border-gray-300" />
                      Enabled
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name={`rule_${r.id}_requireApproval`} defaultChecked={r.requireApproval} className="h-4 w-4 rounded border-gray-300" />
                      Require approval
                    </label>
                  </div>
                  <p className="text-xs text-gray-400">
                    {r.requireApproval ? "Lands in the approvals queue." : "Sends automatically once due."}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>
        ))}

        <div className="flex justify-end">
          <Button type="submit">Save all rules</Button>
        </div>
      </form>
    </div>
  );
}
