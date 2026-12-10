"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { markReviewed } from "./actions";

const subscribe = () => () => {};

export function ReviewButton({ invoiceId, version, label, failure }: {
  invoiceId: string;
  version: number;
  label: string;
  failure: string;
}) {
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  const router = useRouter();
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  return <>
    <button type="button" disabled={!hydrated || pending} className="rounded border px-3 py-2" onClick={() => {
      setFailed(false);
      startTransition(async () => {
        const data = new FormData();
        data.set("invoiceId", invoiceId);
        data.set("version", String(version));
        try {
          await markReviewed(data);
          router.refresh();
        } catch {
          setFailed(true);
        }
      });
    }}>{label}</button>
    {failed && <p role="alert" className="text-sm">{failure}</p>}
  </>;
}
