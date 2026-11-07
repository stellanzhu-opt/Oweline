import type { Metadata } from "next";
import LegalPage from "@/components/marketing/legal-page";

export const metadata: Metadata = {
  title: "Data Processing Addendum",
  alternates: { canonical: "/dpa", languages: { en: "/dpa", "zh-CN": "/dpa" } },
};

export default function DpaPage() {
  return <LegalPage kind="dpa" />;
}
