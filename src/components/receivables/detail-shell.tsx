"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

export function DetailShell({ title, closeHref, children }: { title: string; closeHref: string; children: React.ReactNode }) {
  const section = useRef<HTMLElement>(null);
  const router = useRouter();
  useEffect(() => {
    section.current?.focus();
  }, []);

  return (
    <div className="fixed inset-0 z-50 bg-black/40 sm:flex sm:justify-end">
      <section ref={section} tabIndex={-1} aria-label={title} className="h-full overflow-y-auto overscroll-contain bg-background px-4 pb-6 outline-none sm:w-[min(100%,40rem)] sm:px-6"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.defaultPrevented) router.push(closeHref);
        }}>
        {children}
      </section>
    </div>
  );
}
