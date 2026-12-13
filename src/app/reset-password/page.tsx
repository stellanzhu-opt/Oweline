import Link from "next/link";
import { BrandMark } from "@/components/brand-logo";
import { resetPasswordAction } from "@/app/actions";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from "@/components/ui";
import { LanguageToggle } from "@/components/language-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { getLang, createT, type DictKey } from "@/i18n";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

const ERRORS: Record<string, DictKey> = {
  weak: "reset.errorWeak",
  mismatch: "reset.errorMismatch",
};

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const sp = await searchParams;
  const lang = await getLang();
  const t = createT(lang);
  const token = sp.token ?? "";
  return (
    <main className="relative flex min-h-screen items-center justify-center px-6 pb-10 pt-24">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[36rem] bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,hsl(var(--primary)/0.14),transparent_70%)]" />
      <div className="absolute right-6 top-6 z-10 flex items-center gap-2"><LanguageToggle current={lang} /><ThemeToggle label={lang === "zh" ? "切换明暗主题" : "Toggle light and dark theme"} /></div>
      <Card className="relative w-full max-w-sm shadow-md">
        <CardHeader className="items-center text-center">
          <BrandMark className="mb-2 size-11 shadow-md" />
          <CardTitle className="text-lg">{t("reset.title")}</CardTitle>
          <CardDescription>{t("reset.desc")}</CardDescription>
        </CardHeader>
        <CardContent>
          {!token && <p className="mb-4 rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2 text-sm text-destructive">{t("reset.errorInvalid")}</p>}
          {sp.error && ERRORS[sp.error] && <p className="mb-4 rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2 text-sm text-destructive">{t(ERRORS[sp.error])}</p>}
          <form action={resetPasswordAction} className="space-y-4">
            <input type="hidden" name="token" value={token} />
            <div className="space-y-1.5"><Label htmlFor="password">{t("reset.password")}</Label><Input id="password" name="password" type="password" minLength={12} maxLength={128} required autoComplete="new-password" /></div>
            <div className="space-y-1.5"><Label htmlFor="confirmPassword">{t("reset.confirm")}</Label><Input id="confirmPassword" name="confirmPassword" type="password" minLength={12} maxLength={128} required autoComplete="new-password" /></div>
            <Button type="submit" className="w-full" disabled={!token}>{t("reset.submit")}</Button>
          </form>
          <p className="mt-4 text-center text-xs"><Link href="/login" className="font-medium text-primary hover:underline">{t("forgot.back")}</Link></p>
        </CardContent>
      </Card>
    </main>
  );
}
