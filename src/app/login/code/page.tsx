import Link from "next/link";
import { KeyRound } from "lucide-react";
import { requestLoginCodeAction } from "@/app/actions";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from "@/components/ui";
import { LanguageToggle } from "@/components/language-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { TurnstileWidget } from "@/components/turnstile-widget";
import { getLang } from "@/i18n";
import { isTurnstileWidgetEnabled } from "@/lib/security/turnstile";

export default async function LoginCodePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  const lang = await getLang();
  const zh = lang === "zh";
  const turnstileEnabled = isTurnstileWidgetEnabled();

  return (
    <main className="relative flex min-h-screen items-center justify-center px-6 pb-10 pt-24">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[36rem] bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,hsl(var(--primary)/0.14),transparent_70%)]" />
      <div className="absolute right-6 top-6 z-10 flex items-center gap-2"><LanguageToggle current={lang} /><ThemeToggle label={zh ? "切换明暗主题" : "Toggle light and dark theme"} /></div>
      <Card className="relative w-full max-w-sm shadow-md">
        <CardHeader className="items-center text-center">
          <span className="mb-2 flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><KeyRound className="size-5" /></span>
          <CardTitle className="text-lg">{zh ? "用邮箱验证码登录" : "Sign in with an email code"}</CardTitle>
          <CardDescription>
            {zh ? "我们会向你的邮箱发送一个 6 位验证码。" : "We'll send a 6-digit code to your email."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {sp.error && (
            <p className="rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-warning">
              {sp.error === "turnstile" && (zh ? "机器人校验未通过，请重试。" : "Bot verification failed. Please try again.")}
              {sp.error === "rate_limited" && (zh ? "请求过于频繁，请稍后再试。" : "Too many requests. Try again later.")}
              {sp.error === "cooldown" && (zh ? "发送过于频繁，请稍后再试。" : "Too many requests. Try again shortly.")}
              {sp.error === "mail_busy" && (zh ? "邮件服务繁忙，请稍后重试。" : "Email service is busy. Try again later.")}
              {sp.error === "mail_failed" && (zh ? "验证码邮件发送失败，请重试。" : "We could not send the code. Try again.")}
              {sp.error === "invalid_email" && (zh ? "请输入有效的邮箱地址。" : "Enter a valid email address.")}
            </p>
          )}
          <form id="login-code-form" action={requestLoginCodeAction} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email">{zh ? "邮箱" : "Email"}</Label>
              <Input id="email" name="email" type="email" required autoComplete="email" autoFocus className="bg-card" />
            </div>
            <TurnstileWidget action="login_code" />
            <Button type="submit" className="w-full" disabled={turnstileEnabled}>{zh ? "发送登录验证码" : "Send sign-in code"}</Button>
          </form>
          <p className="text-center text-xs text-muted-foreground">
            <Link href="/login" className="font-medium text-primary hover:underline">{zh ? "改用密码登录" : "Use a password instead"}</Link>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
