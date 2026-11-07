import type { Metadata } from "next";
import LegalPage from "@/components/marketing/legal-page";

export const metadata: Metadata = {
  title: "Privacy Policy",
  alternates: { canonical: "/privacy", languages: { en: "/privacy", "zh-CN": "/privacy" } },
};

export default function PrivacyPage() {
  return <LegalPage kind="privacy" />;
}
