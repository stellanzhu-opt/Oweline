import Link from "next/link";
import { MailCheck } from "lucide-react";
import { cookies } from "next/headers";
import { requestSignupCodeAction, verifySignupCodeAction } from "@/app/actions";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from "@/components/ui";
import { LanguageToggle } from "@/components/language-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { TurnstileWidget } from "@/components/turnstile-widget";
import { getLang } from "@/i18n";
import { isTurnstileWidgetEnabled } from "@/lib/security/turnstile";

const ERRORS: Record<string, { en: string; zh: string }> = {
  wrong_code: { en: "That code is not correct.", zh: "验证码不正确。" },
  expired: { en: "This code expired. Request a new one.", zh: "验证码已过期，请重新获取。" },
  consumed: { en: "This code was already used.", zh: "该验证码已被使用。" },
  too_many_attempts: { en: "Too many attempts. Request a new code.", zh: "尝试次数过多，请重新获取验证码。" },
  not_found: { en: "This code is invalid.", zh: "验证码无效。" },
  rate_limited: { en: "Too many requests. Try again later.", zh: "请求过于频繁，请稍后再试。" },
};

export default async function SignupVerifyPage({ searchParams }: { searchParams: Promise<{ challenge?: string; error?: string }> }) {
  const sp = await searchParams;
  const lang = await getLang();
  const zh = lang === "zh";
  const email = (await cookies()).get("cr_auth_email")?.value ?? "";
  const error = sp.error ? ERRORS[sp.error] : undefined;
  const turnstileEnabled = isTurnstileWidgetEnabled();

  return (
    <main className="relative flex min-h-screen items-center justify-center px-6 pb-10 pt-24">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[36rem] bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,hsl(var(--primary)/0.14),transparent_70%)]" />
      <div className="absolute right-6 top-6 z-10 flex items-center gap-2"><LanguageToggle current={lang} /><ThemeToggle label={zh ? "切换明暗主题" : "Toggle light and dark theme"} /></div>
      <Card className="relative w-full max-w-md shadow-md">
        <CardHeader className="items-center text-center">
          <span className="mb-2 flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><MailCheck className="size-5" /></span>
          <CardTitle className="text-lg">{zh ? "输入验证码" : "Enter your code"}</CardTitle>
          <CardDescription>
            {zh ? `我们向 ${email || "你的邮箱"} 发送了 6 位验证码。` : `We sent a 6-digit code to ${email || "your email"}.`}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && <p className="rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2 text-sm text-destructive">{zh ? error.zh : error.en}</p>}
          <form action={verifySignupCodeAction} className="space-y-4">
            <input type="hidden" name="challengeId" value={sp.challenge ?? ""} />
            <div className="space-y-1.5">
              <Label htmlFor="code">{zh ? "6 位验证码" : "6-digit code"}</Label>
              <Input
                id="code"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                autoFocus
                className="bg-card text-center font-mono text-lg tracking-[0.4em]"
              />
            </div>
            <Button type="submit" className="w-full">{zh ? "验证并继续" : "Verify and continue"}</Button>
          </form>

          <form id="signup-code-resend-form" action={requestSignupCodeAction} className="space-y-3 border-t border-border pt-4">
            <input type="hidden" name="email" value={email} />
            <input type="hidden" name="turnstileAction" value="signup_resend" />
            <TurnstileWidget action="signup_resend" />
            <Button type="submit" variant="outline" className="w-full" disabled={turnstileEnabled}>{zh ? "重新发送验证码" : "Resend code"}</Button>
          </form>

          <p className="text-center text-xs text-muted-foreground">
            <Link href="/signup" className="font-medium text-primary hover:underline">{zh ? "返回并更换邮箱" : "Use a different email"}</Link>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
