"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { recordPublicExperience } from "@/app/audit/demo/actions";

export function HeroLink({ href, className, children }: { href: "/audit/demo" | "/signup"; className: string; children: ReactNode }) {
  return <Link href={href} className={className} onClick={() => {
    void recordPublicExperience(href === "/audit/demo" ? "hero_demo_clicked" : "hero_signup_clicked").catch(() => {});
  }}>{children}</Link>;
}
