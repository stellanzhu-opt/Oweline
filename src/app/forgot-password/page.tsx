import Link from "next/link";
import { BrandMark } from "@/components/brand-logo";
import { requestPasswordResetAction } from "@/app/actions";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from "@/components/ui";
import { LanguageToggle } from "@/components/language-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { getLang, createT } from "@/i18n";
import { TurnstileWidget } from "@/components/turnstile-widget";
import { isTurnstileWidgetEnabled } from "@/lib/security/turnstile";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ sent?: string; error?: string }> }) {
  const sp = await searchParams;
  const lang = await getLang();
  const t = createT(lang);
  const turnstileEnabled = isTurnstileWidgetEnabled();
  return (
    <main className="relative flex min-h-screen items-center justify-center px-6 pb-10 pt-24">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[36rem] bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,hsl(var(--primary)/0.14),transparent_70%)]" />
      <div className="absolute right-6 top-6 z-10 flex items-center gap-2"><LanguageToggle current={lang} /><ThemeToggle label={lang === "zh" ? "切换明暗主题" : "Toggle light and dark theme"} /></div>
      <Card className="relative w-full max-w-sm shadow-md">
        <CardHeader className="items-center text-center">
          <BrandMark className="mb-2 size-11 shadow-md" />
          <CardTitle className="text-lg">{t("forgot.title")}</CardTitle>
          <CardDescription>{t("forgot.desc")}</CardDescription>
        </CardHeader>
        <CardContent>
          {sp.sent === "1" && <p className="mb-4 rounded-lg border border-success/25 bg-success/10 px-3 py-2 text-sm text-success">{t("forgot.sent")}</p>}
          {sp.error === "email" && <p className="mb-4 rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2 text-sm text-destructive">{t("forgot.errorEmail")}</p>}
          {sp.error === "invalid" && <p className="mb-4 rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2 text-sm text-destructive">{t("reset.errorInvalid")}</p>}
          {sp.error === "turnstile" && <p className="mb-4 rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-warning">{lang === "zh" ? "机器人校验未通过，请重试。" : "Bot verification failed. Please try again."}</p>}
          {sp.error === "mail_busy" && <p className="mb-4 rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-warning">{lang === "zh" ? "邮件服务繁忙，请稍后重试。" : "Email service is busy. Try again later."}</p>}
          <form id="forgot-password-form" action={requestPasswordResetAction} className="space-y-4">
            <div className="space-y-1.5"><Label htmlFor="email">{t("login.email")}</Label><Input id="email" name="email" type="email" required autoComplete="email" /></div>
            <TurnstileWidget action="reset" />
            <Button type="submit" className="w-full" disabled={turnstileEnabled}>{t("forgot.submit")}</Button>
          </form>
          <p className="mt-4 text-center text-xs"><Link href="/login" className="font-medium text-primary hover:underline">{t("forgot.back")}</Link></p>
        </CardContent>
      </Card>
    </main>
  );
}



