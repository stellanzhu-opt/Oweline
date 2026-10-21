import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ThemeProvider } from "@/components/theme-provider";
import { getLang } from "@/i18n";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
  title: {
    default: "ChargeRecover — Recover failed payments without chasing customers",
    template: "%s · ChargeRecover",
  },
  description:
    "ChargeRecover connects to Stripe, classifies failed payments, and runs approval-first follow-ups across email and Telegram.",
  applicationName: "ChargeRecover",
  keywords: ["Stripe dunning", "failed payments", "accounts receivable", "invoice recovery", "B2B billing"],
  authors: [{ name: "ChargeRecover" }],
  creator: "ChargeRecover",
  openGraph: {
    type: "website",
    siteName: "ChargeRecover",
    title: "ChargeRecover — Recover failed payments without chasing customers",
    description: "Classify declines, run approval-first recovery cadences, and attribute every recovered dollar.",
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "ChargeRecover" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "ChargeRecover",
    description: "Recover failed payments without chasing customers.",
    images: ["/opengraph-image"],
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8f5ef" },
    { media: "(prefers-color-scheme: dark)", color: "#0e141d" },
  ],
};

const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem('cr-theme');var d=t==='dark';document.documentElement.classList.toggle('dark',d);document.documentElement.style.colorScheme=d?'dark':'light';}catch(e){}})();`;

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const lang = await getLang();
  return (
    <html lang={lang === "zh" ? "zh-CN" : "en"} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-background text-foreground antialiased">
        <a
          href="#main-content"
          className="fixed left-4 top-3 z-[100] -translate-y-20 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-lg transition-transform focus:translate-y-0"
        >
          Skip to content
        </a>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
