"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

export function DetailShell({ title, closeHref, children }: { title: string; closeHref: string; children: React.ReactNode }) {
  const modal = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  useEffect(() => {
    const dialog = modal.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);

  return (
    <dialog ref={modal} aria-label={title}
      className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto overscroll-contain bg-background px-4 pb-6 text-foreground backdrop:bg-black/40 sm:w-[min(100%,40rem)] sm:px-6"
      onCancel={(event) => { event.preventDefault(); router.push(closeHref); }}>
      <section aria-label={title}>
        {children}
      </section>
    </dialog>
  );
}
