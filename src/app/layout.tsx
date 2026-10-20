import type { Metadata } from "next";
import "./globals.css";
import { getLang } from "@/i18n";

export const metadata: Metadata = {
  title: "ChargeRecover — Get invoices paid faster",
  description: "Recovery & dunning assistant for Stripe-powered B2B businesses.",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const lang = await getLang();
  return (
    <html lang={lang === "zh" ? "zh-CN" : "en"}>
      <body className="bg-background text-foreground antialiased">{children}</body>
    </html>
  );
}

