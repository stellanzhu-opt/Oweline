import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ChargeRecover — Get invoices paid faster",
  description: "Recovery & dunning assistant for Stripe-powered B2B businesses.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="bg-gray-50 text-gray-900 antialiased">{children}</body>
    </html>
  );
}
