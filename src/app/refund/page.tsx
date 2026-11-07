import type { Metadata } from "next";
import LegalPage from "@/components/marketing/legal-page";

export const metadata: Metadata = {
  title: "Refund and Cancellation Policy",
  alternates: { canonical: "/refund", languages: { en: "/refund", "zh-CN": "/refund" } },
};

export default function Page() {
  return <LegalPage kind="refund" />;
}
