import Link from "next/link";
import { BrandMark } from "@/components/brand-logo";
import { requestSignupCodeAction } from "@/app/actions";
import { Button, Card, CardContent, CardDescription, CardHeader, Input, Label } from "@/components/ui";
import { LanguageToggle } from "@/components/language-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { TurnstileWidget } from "@/components/turnstile-widget";
import { getLang, createT, type DictKey } from "@/i18n";
import { GoogleOAuthButton } from "@/components/google-oauth-button";
import { isGoogleOAuthConfigured } from "@/lib/security/google-oauth";
import { isTurnstileWidgetEnabled } from "@/lib/security/turnstile";

const ERRORS: Record<string, DictKey> = {
  invalid_email: "signup.error.invalid_email",
  rate_limited: "signup.error.rate_limited",
};

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ error?: string; plan?: string; cycle?: string }> }) {
  const sp = await searchParams;
  const lang = await getLang();
  const t = createT(lang);
  const zh = lang === "zh";
  const intentPlan = sp.plan === "starter" || sp.plan === "growth" ? sp.plan : "";
  const intentCycle = sp.cycle === "month" || sp.cycle === "quarter" || sp.cycle === "year" ? sp.cycle : "";
  const errorKey = sp.error ? ERRORS[sp.error] : undefined;
  const googleEnabled = isGoogleOAuthConfigured();
  const turnstileEnabled = isTurnstileWidgetEnabled();

  return (
    <main id="main-content" className="relative flex min-h-screen items-center justify-center px-6 pb-10 pt-24">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[36rem] bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,hsl(var(--primary)/0.14),transparent_70%)]" />
      <div className="absolute right-6 top-6 z-10 flex items-center gap-2"><LanguageToggle current={lang} /><ThemeToggle label={zh ? "切换明暗主题" : "Toggle light and dark theme"} /></div>
      <Card className="relative w-full max-w-md shadow-md">
        <CardHeader className="items-center text-center">
          <BrandMark className="mb-2 size-11 shadow-md" />
          <h1 className="text-lg font-semibold">{zh ? "创建 Oweline 账号" : "Create your Oweline account"}</h1>
          <CardDescription>
            {zh ? "输入邮箱，我们会发送 6 位验证码。下一步再设置密码。" : "Enter your email and we'll send a 6-digit code. You'll set a password next."}
          </CardDescription>
          <p className="text-xs leading-5 text-muted-foreground">
            {zh ? "14 天试用，无需信用卡。Stripe 只读连接可在工作区随时断开。" : "Start a 14-day trial without a card. You can disconnect your read-only Stripe connection from the workspace."}
          </p>
        </CardHeader>
        <CardContent>
          {errorKey && (
            <p className="mb-4 rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-warning">{t(errorKey)}</p>
          )}
          {sp.error && !errorKey && (
            <p className="mb-4 rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-warning">
              {sp.error === "turnstile" && (zh ? "机器人校验未通过，请重试。" : "Bot verification failed. Please try again.")}
              {sp.error === "cooldown" && (zh ? "发送过于频繁，请稍后再试。" : "Too many requests. Try again shortly.")}
              {sp.error === "mail_busy" && (zh ? "邮件服务繁忙，请稍后重试。" : "Email service is busy. Try again later.")}
              {sp.error === "mail_failed" && (zh ? "验证码邮件发送失败，请重试。" : "We could not send the code. Try again.")}
              {sp.error === "ticket" && (zh ? "注册会话已过期，请重新开始。" : "Your signup session expired. Please start again.")}
            </p>
          )}
          {googleEnabled && (
            <div className="mb-4 space-y-4">
              <GoogleOAuthButton label={t("login.continueWithGoogle")} intentPlan={intentPlan || undefined} intentCycle={intentCycle || undefined} />
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <span className="h-px flex-1 bg-border" />
                <span>{t("login.or")}</span>
                <span className="h-px flex-1 bg-border" />
              </div>
            </div>
          )}
          <form id="signup-form" action={requestSignupCodeAction} className="space-y-4">
            {intentPlan && <input type="hidden" name="intentPlan" value={intentPlan} />}
            {intentCycle && <input type="hidden" name="intentCycle" value={intentCycle} />}
            <div className="space-y-1.5">
              <Label htmlFor="email">{t("signup.email")}</Label>
              <Input id="email" name="email" type="email" required autoComplete="email" className="bg-card" />
              <p className="text-xs text-muted-foreground">
                {zh ? "我们将验证码发到此邮箱。数据处理方式见" : "We send the verification code to this address. See the "}
                <Link href="/privacy" target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">{zh ? "隐私政策" : "Privacy Policy"}</Link>
                {zh ? "与" : " and "}
                <Link href="/terms" target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">{zh ? "服务条款" : "Terms of Service"}</Link>
                {zh ? "。" : "."}
              </p>
            </div>
            <TurnstileWidget action="signup" />
            <Button type="submit" className="w-full" disabled={turnstileEnabled}>{zh ? "发送验证码" : "Send verification code"}</Button>
            <p className="text-center text-xs text-muted-foreground">
              {t("signup.haveAccount")}{" "}
              <Link href="/login" className="font-medium text-primary hover:underline">{t("signup.loginLink")}</Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
