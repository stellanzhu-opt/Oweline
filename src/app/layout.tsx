import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ThemeProvider } from "@/components/theme-provider";
import { VisitTracker } from "@/components/visit-tracker";
import { getLang } from "@/i18n";
import { headers } from "next/headers";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
  title: {
    default: "Oweline — Recover failed payments without chasing customers",
    template: "%s · Oweline",
  },
  description:
    "Oweline connects to Stripe, classifies failed payments, and runs approval-first follow-ups across email and Telegram.",
  applicationName: "Oweline",
  keywords: ["Stripe dunning", "failed payments", "accounts receivable", "invoice recovery", "B2B billing"],
  authors: [{ name: "Oweline" }],
  creator: "Oweline",
  openGraph: {
    type: "website",
    siteName: "Oweline",
    title: "Oweline — Recover failed payments without chasing customers",
    description: "Classify declines, run approval-first recovery cadences, and attribute every recovered dollar.",
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "Oweline" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Oweline",
    description: "Recover failed payments without chasing customers.",
    images: ["/opengraph-image"],
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0e141d" },
    { media: "(prefers-color-scheme: light)", color: "#f8f5ef" },
  ],
};

const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem('cr-theme');var d=t!=='light';document.documentElement.classList.toggle('dark',d);document.documentElement.style.colorScheme=d?'dark':'light';}catch(e){}})();`;

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const lang = await getLang();
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang={lang === "zh" ? "zh-CN" : "en"} className="dark" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <script suppressHydrationWarning nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-background text-foreground antialiased">
        <a
          href="#main-content"
          className="fixed left-4 top-3 z-[100] -translate-y-20 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-lg transition-transform focus:translate-y-0"
        >
          Skip to content
        </a>
        <ThemeProvider>
          <VisitTracker />
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
