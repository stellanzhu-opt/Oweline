import type Stripe from "stripe";
import { after, NextResponse } from "next/server";
import type { stripeConnections } from "@/db/schema";
import type { StripeEventInput } from "./events";
import {
  acceptStripeMerchantEvent, processStripeMerchantEvent, stripeMerchantEventProcessed, stripeMerchantEventsEnabled,
} from "./merchant-events";
import { stripeLivemodeMatches } from "./mode";

export async function receiveStripeMerchantWebhook(
  connection: typeof stripeConnections.$inferSelect, verified: Stripe.Event, tenantEndpoint: boolean,
) {
  const account = verified.account ?? "";
  if (!connection.stripeAccountId || (!tenantEndpoint && !account)
    || (account && account !== connection.stripeAccountId)) {
    return NextResponse.json({ error: "invalid connected account event" }, { status: 400 });
  }
  if (!stripeLivemodeMatches(verified.livemode)) {
    return NextResponse.json({ error: "livemode_mismatch" }, { status: 400 });
  }
  if (verified.type.startsWith("customer.subscription.") || verified.type === "checkout.session.completed") {
    return NextResponse.json({ error: "billing events are platform-only" }, { status: 400 });
  }
  const event = {
    id: verified.id,
    type: verified.type,
    account,
    livemode: verified.livemode,
    data: verified.data as unknown as StripeEventInput["data"],
  };
  try {
    const result = await acceptStripeMerchantEvent(connection, {
      ...event, apiVersion: verified.api_version ?? null, created: verified.created,
    });
    if (result.state === "mismatch" || result.state === "invalid_object") {
      return NextResponse.json({ error: result.state }, { status: 400 });
    }
    if (result.state === "legacy_pending") {
      return NextResponse.json({ error: "retry_later" }, { status: 503 });
    }
    if (!stripeMerchantEventsEnabled()
      && (result.state === "queued" || (result.state === "duplicate" && !result.processed))) {
      const outcome = await processStripeMerchantEvent(result.id);
      if (outcome === "processed" || await stripeMerchantEventProcessed(result.id)) {
        return NextResponse.json({ ok: true, handled: "processed" });
      }
      return NextResponse.json({ error: "retry_later" }, { status: 503 });
    }
    if (result.state === "queued") {
      after(async () => {
        try {
          await processStripeMerchantEvent(result.id);
        } catch {
          console.error("[stripe-events] post-response worker failed");
        }
      });
    }
    return NextResponse.json({ ok: true, handled: result.state });
  } catch {
    return NextResponse.json({ error: "event_queue_unavailable" }, { status: 503 });
  }
}
