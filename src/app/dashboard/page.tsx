import { redirect } from "next/navigation";
import { getReadyDb } from "@/db";
import { getSessionOrg } from "@/lib/org";
import { workbenchEnabled } from "@/lib/receivables/rollout";
import OverviewPage from "./overview/page";

export const dynamic = "force-dynamic";

export default async function DashboardPage(props: Parameters<typeof OverviewPage>[0]) {
  await getReadyDb();
  const session = await getSessionOrg();
  if (session && workbenchEnabled(session.org.id)) {
    const { synced, sync } = await props.searchParams;
    const query = new URLSearchParams();
    if (synced) query.set("synced", synced);
    if (sync) query.set("sync", sync);
    redirect(query.size ? `/dashboard/receivables?${query}` : "/dashboard/receivables");
  }
  return OverviewPage(props);
}
