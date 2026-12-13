import Link from "next/link";
import { MailCheck } from "lucide-react";
import { resendVerificationAction, verifyEmailAction } from "@/app/actions";
import { getCurrentUser } from "@/lib/security/authz";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui";
import { LanguageToggle } from "@/components/language-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { getLang } from "@/i18n";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ token?: string; required?: string; sent?: string; error?: string }> }) {
  const sp = await searchParams;
  const lang = await getLang();
  const zh = lang === "zh";
  const current = await getCurrentUser();
  const verified = !!current?.user.emailVerifiedAt;
  return (
    <main className="relative flex min-h-screen items-center justify-center px-6 pb-10 pt-24">
      <div className="absolute right-6 top-6 z-10 flex items-center gap-2"><LanguageToggle current={lang} /><ThemeToggle label={zh ? "切换明暗主题" : "Toggle light and dark theme"} /></div>
      <Card className="relative w-full max-w-md shadow-md">
        <CardHeader className="items-center text-center">
          <span className="mb-2 flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><MailCheck className="size-5" /></span>
          <CardTitle>{verified ? (zh ? "邮箱已验证" : "Email verified") : (zh ? "验证你的邮箱" : "Verify your email")}</CardTitle>
          <CardDescription>{verified ? (zh ? "你可以返回工作区继续操作。" : "You can return to the workspace and continue.") : (zh ? "验证邮箱后才能连接 Stripe、发送邮件、导入或导出数据。" : "Verify your email before connecting Stripe, sending, importing, or exporting data.")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {sp.error === "invalid" && <p className="rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2 text-sm text-destructive">{zh ? "验证链接无效或已过期。" : "This verification link is invalid or expired."}</p>}
          {sp.error === "rate_limited" && <p className="rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-warning">{zh ? "请求过于频繁，请稍后再试。" : "Too many requests. Try again later."}</p>}
          {sp.sent === "1" && <p className="rounded-lg border border-success/25 bg-success/10 px-3 py-2 text-sm text-success">{zh ? "新的验证邮件已发送。" : "A new verification email was sent."}</p>}
          {!verified && sp.token && (
            <form action={verifyEmailAction}>
              <input type="hidden" name="token" value={sp.token} />
              <Button type="submit" className="w-full">{zh ? "确认验证" : "Confirm verification"}</Button>
            </form>
          )}
          {!verified && current && !sp.token && (
            <form action={resendVerificationAction}>
              <Button type="submit" variant="outline" className="w-full">{zh ? "重新发送验证邮件" : "Resend verification email"}</Button>
            </form>
          )}
          <p className="text-center text-xs"><Link href={current ? "/dashboard" : "/login"} className="font-medium text-primary hover:underline">{current ? (zh ? "返回工作区" : "Back to workspace") : (zh ? "返回登录" : "Back to sign in")}</Link></p>
        </CardContent>
      </Card>
    </main>
  );
}
