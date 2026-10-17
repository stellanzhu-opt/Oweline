import { getReadyDb, db } from "@/db";
import { orgs, stripeConnections } from "@/db/schema";
import { eq } from "drizzle-orm";
import { saveOrgAction, simulateConnectAction, disconnectAction } from "@/app/actions";
import { getStripeMode } from "@/lib/stripe/provider";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, Button, Badge, Input, Label } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  await getReadyDb();
  const [org] = await db.select().from(orgs).limit(1);
  const [conn] = org
    ? await db.select().from(stripeConnections).where(eq(stripeConnections.orgId, org.id)).limit(1)
    : [undefined];
  const mode = getStripeMode();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
        <p className="text-sm text-gray-500">Brand identity, reply-to address, and your Stripe connection.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Organization</CardTitle>
          <CardDescription>Used in every dunning email and the public audit page.</CardDescription>
        </CardHeader>
        <CardContent>
          <form action={saveOrgAction} className="grid max-w-xl gap-4 sm:grid-cols-2">
            <div>
              <Label>Brand name</Label>
              <Input name="brandName" defaultValue={org?.brandName ?? ""} className="mt-1" />
            </div>
            <div>
              <Label>Reply-to email</Label>
              <Input name="replyToEmail" type="email" defaultValue={org?.replyToEmail ?? ""} className="mt-1" />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit">Save organization</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            Stripe connection
            <Badge variant={conn?.status === "active" ? "success" : "muted"}>
              {conn?.status ?? "disconnected"}
            </Badge>
          </CardTitle>
          <CardDescription>
            {mode === "mock"
              ? "Mock mode: the connect button simulates a completed Connect OAuth flow so you can exercise the full pipeline."
              : "Live mode: connect through the real Stripe Connect OAuth flow (read-only scope)."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid max-w-xl gap-3 text-sm text-gray-600">
            <div className="flex justify-between border-b border-gray-100 pb-2">
              <span>Account</span>
              <span className="font-mono text-xs">{conn?.stripeAccountId ?? "—"}</span>
            </div>
            <div className="flex justify-between border-b border-gray-100 pb-2">
              <span>Scope</span>
              <span>{conn?.scope ?? "—"}</span>
            </div>
            <div className="flex justify-between border-b border-gray-100 pb-2">
              <span>Last sync</span>
              <span>{conn?.lastSyncAt ? new Date(conn.lastSyncAt).toLocaleString() : "never"}</span>
            </div>
          </div>

          <div className="flex gap-2">
            {conn?.status === "active" ? (
              <form action={disconnectAction}>
                <Button variant="outline" type="submit">Disconnect</Button>
              </form>
            ) : mode === "mock" ? (
              <form action={simulateConnectAction}>
                <Button type="submit">Connect Stripe (simulated)</Button>
              </form>
            ) : (
              <a href="/api/stripe/oauth/start">
                <Button type="button">Connect with Stripe</Button>
              </a>
            )}
          </div>

          <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 p-4 text-xs text-gray-500">
            <p className="font-medium text-gray-700">Webhook endpoint (register in live mode)</p>
            <code className="mt-1 block font-mono">{appUrl}/api/webhooks/stripe/connect</code>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
