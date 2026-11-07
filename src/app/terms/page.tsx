import type { Metadata } from "next";
import LegalPage from "@/components/marketing/legal-page";

export const metadata: Metadata = {
  title: "Terms of Service",
  alternates: { canonical: "/terms", languages: { en: "/terms", "zh-CN": "/terms" } },
};

export default function TermsPage() {
  return <LegalPage kind="terms" />;
}
