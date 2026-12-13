import Link from "next/link";
import { BrandMark } from "@/components/brand-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { signInCredentialsAction, signInDemoAction } from "@/app/actions";
import { Button, Card, CardContent, CardDescription, CardHeader, Input, Label } from "@/components/ui";
import { LanguageToggle } from "@/components/language-toggle";
import { getLang, createT } from "@/i18n";
import { isDemoLoginAllowed } from "@/lib/stripe/mode";
import { getRequestIdentity } from "@/lib/security/request";
import { shouldRequireLoginTurnstile } from "@/lib/security/login-risk";
import { TurnstileWidget } from "@/components/turnstile-widget";
import { GoogleOAuthButton } from "@/components/google-oauth-button";
import { isGoogleOAuthConfigured } from "@/lib/security/google-oauth";
import { getReadyDb } from "@/db";
import { isTurnstileWidgetEnabled } from "@/lib/security/turnstile";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  const lang = await getLang();
  const t = createT(lang);
  const demoEnabled = isDemoLoginAllowed();
  // The login risk scan reads security_events directly, so the embedded
  // database must exist before the first query runs.
  await getReadyDb();
  const identity = await getRequestIdentity();
  const needsTurnstile = sp.error === "turnstile" || await shouldRequireLoginTurnstile({ ipHash: identity.ipHash });
  const turnstileEnabled = needsTurnstile && isTurnstileWidgetEnabled();
  const googleEnabled = isGoogleOAuthConfigured();
  const googleErrorKey = sp.error === "google_unverified"
    ? "login.errorGoogleUnverified"
    : sp.error === "google_account_exists"
      ? "login.errorGoogleAccountExists"
      : sp.error === "google_account_disabled"
        ? "login.errorGoogleDisabled"
        : sp.error === "google_pending"
          ? "login.errorGooglePending"
          : sp.error === "google_unavailable"
            ? "login.errorGoogleUnavailable"
            : sp.error && /^(google_|OAuth|Callback|AccessDenied|Configuration)/.test(sp.error)
              ? "login.errorGoogleFailed"
              : null;
  return (
    <main id="main-content" className="relative flex min-h-screen items-center justify-center px-6 pb-10 pt-24">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[36rem] bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,hsl(var(--primary)/0.14),transparent_70%)]" />
      <div className="absolute right-6 top-6 z-10 flex items-center gap-2"><LanguageToggle current={lang} /><ThemeToggle label={lang === "zh" ? "切换明暗主题" : "Toggle light and dark theme"} /></div>
      <Card className="relative w-full max-w-sm shadow-md">
        <CardHeader className="items-center text-center">
          <BrandMark className="mb-2 size-11 shadow-md" />
          <h1 className="text-lg font-semibold">{t("login.title")}</h1>
          <CardDescription>{t("login.desc")}</CardDescription>
        </CardHeader>
        <CardContent>
          {sp.error === "credentials" && (
            <p className="mb-4 rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2 text-sm text-destructive">{t("login.errorCredentials")}</p>
          )}
          {sp.error === "demo_disabled" && (
            <p className="mb-4 rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2 text-sm text-destructive">{t("login.errorDemoDisabled")}</p>
          )}
          {sp.error === "turnstile" && (
            <p className="mb-4 rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-warning">
              {lang === "zh" ? "机器人校验未通过，请重试。" : "Bot verification failed. Please try again."}
            </p>
          )}
          {googleErrorKey && (
            <p className="mb-4 rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2 text-sm text-destructive">{t(googleErrorKey)}</p>
          )}
          {googleEnabled && (
            <div className="mb-4 space-y-4">
              <GoogleOAuthButton label={t("login.continueWithGoogle")} />
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <span className="h-px flex-1 bg-border" />
                <span>{t("login.or")}</span>
                <span className="h-px flex-1 bg-border" />
              </div>
            </div>
          )}
          <form id="login-form" action={signInCredentialsAction} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email">{t("login.email")}</Label>
              <Input id="email" name="email" type="email" required autoComplete="email" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">{t("login.password")}</Label>
              <Input id="password" name="password" type="password" required autoComplete="current-password" />
            </div>
            <div className="text-right"><Link href="/forgot-password" className="text-xs font-medium text-primary hover:underline">{t("login.forgot")}</Link></div>
            {needsTurnstile && <TurnstileWidget action="login" />}
            <Button type="submit" className="w-full" disabled={turnstileEnabled}>{t("login.submit")}</Button>
          </form>
          <p className="mt-3 text-center text-xs">
            <Link href="/login/code" className="font-medium text-primary hover:underline">
              {lang === "zh" ? "改用邮箱验证码登录 →" : "Email me a code instead →"}
            </Link>
          </p>
          <div className="mt-4 border-t border-border pt-4">
            <p className="text-center text-xs text-muted-foreground">{t("login.noAccount")}</p>
            <Link href="/signup" className="mt-2 block">
              <Button type="button" variant="outline" className="w-full">{t("login.createAccount")}</Button>
            </Link>
          </div>
          {demoEnabled && (
            <form action={signInDemoAction} className="mt-3">
              <Button type="submit" variant="outline" className="w-full">{t("login.demoBtn")}</Button>
            </form>
          )}
          <p className="mt-3 text-center text-xs text-muted-foreground">{t("login.note")}</p>
          <p className="mt-4 text-center text-[11px] text-muted-foreground">
            <Link href="/terms" target="_blank" rel="noopener noreferrer" className="hover:underline">{lang === "zh" ? "服务条款" : "Terms"}</Link>
            <span className="mx-1.5">·</span>
            <Link href="/privacy" target="_blank" rel="noopener noreferrer" className="hover:underline">{lang === "zh" ? "隐私政策" : "Privacy"}</Link>
            <span className="mx-1.5">·</span>
            <Link href="/legal" className="hover:underline">{lang === "zh" ? "全部法律文档" : "All legal documents"}</Link>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
