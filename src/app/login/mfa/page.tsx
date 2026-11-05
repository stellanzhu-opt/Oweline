import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { signInMfaAction } from "@/app/actions";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from "@/components/ui";
import { LanguageToggle } from "@/components/language-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { getLang } from "@/i18n";

export const dynamic = "force-dynamic";

export default async function MfaLoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  const lang = await getLang();
  const zh = lang === "zh";
  return (
    <main className="relative flex min-h-screen items-center justify-center px-6 pb-10 pt-24">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[36rem] bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,hsl(var(--primary)/0.14),transparent_70%)]" />
      <div className="absolute right-6 top-6 z-10 flex items-center gap-2"><LanguageToggle current={lang} /><ThemeToggle label={zh ? "切换明暗主题" : "Toggle light and dark theme"} /></div>
      <Card className="relative w-full max-w-sm shadow-md">
        <CardHeader className="items-center text-center">
          <span className="mb-2 flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><ShieldCheck className="size-5" /></span>
          <CardTitle className="text-lg">{zh ? "完成两步验证" : "Complete two-step verification"}</CardTitle>
          <CardDescription>{zh ? "输入身份验证器中的 6 位代码，或使用一个恢复码。" : "Enter the 6-digit code from your authenticator or use a recovery code."}</CardDescription>
        </CardHeader>
        <CardContent>
          {sp.error === "invalid" && <p className="mb-4 rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2 text-sm text-destructive">{zh ? "代码无效或挑战已过期。" : "The code is invalid or the challenge expired."}</p>}
          <form action={signInMfaAction} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="code">{zh ? "验证码或恢复码" : "Verification or recovery code"}</Label>
              <Input id="code" name="code" autoComplete="one-time-code" inputMode="numeric" required autoFocus />
            </div>
            <Button type="submit" className="w-full">{zh ? "验证并登录" : "Verify and sign in"}</Button>
          </form>
          <p className="mt-4 text-center text-xs"><Link href="/login" className="font-medium text-primary hover:underline">{zh ? "返回登录" : "Back to sign in"}</Link></p>
        </CardContent>
      </Card>
    </main>
  );
}
