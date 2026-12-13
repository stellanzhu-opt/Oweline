import type { Metadata } from "next";
import LegalPage from "@/components/marketing/legal-page";

export const metadata: Metadata = {
  title: "Data Processing Addendum",
  alternates: { canonical: "/dpa" },
};

export default function DpaPage() {
  return <LegalPage kind="dpa" />;
}
