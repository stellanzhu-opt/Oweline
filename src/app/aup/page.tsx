import type { Metadata } from "next";
import LegalPage from "@/components/marketing/legal-page";

export const metadata: Metadata = {
  title: "Acceptable Use Policy",
  alternates: { canonical: "/aup", languages: { en: "/aup", "zh-CN": "/aup" } },
};

export default function Page() {
  return <LegalPage kind="aup" />;
}
