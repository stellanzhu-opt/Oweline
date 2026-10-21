import Link from "next/link";
import { Zap } from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";
import { signUpAction } from "@/app/actions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, Select, Button } from "@/components/ui";
import { LanguageToggle } from "@/components/language-toggle";
import { getLang, createT, type DictKey } from "@/i18n";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, DictKey> = {
  invalid_email: "signup.error.invalid_email",
  weak_password: "signup.error.weak_password",
  missing_brand: "signup.error.missing_brand",
  email_taken: "signup.error.email_taken",
};

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  const lang = await getLang();
  const t = createT(lang);
  return (
    <main className="relative flex min-h-screen items-center justify-center px-6 pb-10 pt-24">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[36rem] bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,hsl(var(--primary)/0.14),transparent_70%)]" />
      <div className="absolute right-6 top-6 z-10 flex items-center gap-2"><LanguageToggle current={lang} /><ThemeToggle label={lang === "zh" ? "切换明暗主题" : "Toggle light and dark theme"} /></div>
      <Card className="relative w-full max-w-md shadow-md">
        <CardHeader className="items-center text-center">
          <span className="mb-2 flex size-11 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-[#c63f1c] text-primary-foreground shadow-md [&_svg]:size-5"><Zap /></span>
          <CardTitle className="text-lg">{t("signup.title")}</CardTitle>
          <CardDescription>{t("signup.desc")}</CardDescription>
        </CardHeader>
        <CardContent>
          {sp.error && ERRORS[sp.error] && (
            <p className="mb-4 rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-warning">{t(ERRORS[sp.error])}</p>
          )}
          <form action={signUpAction} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email">{t("signup.email")}</Label>
              <Input id="email" name="email" type="email" required className="bg-card" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">{t("signup.password")}</Label>
              <Input id="password" name="password" type="password" minLength={8} required className="bg-card" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="brandName">{t("signup.brandName")}</Label>
              <Input id="brandName" name="brandName" required className="bg-card" />
              <p className="text-xs text-muted-foreground">{t("signup.brandHint")}</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="invoiceVolumeBracket">{t("signup.volume")}</Label>
              <Select id="invoiceVolumeBracket" name="invoiceVolumeBracket" defaultValue="lt40k" className="bg-card">
                <option value="lt40k">{t("signup.volume.lt40k")}</option>
                <option value="40to200">{t("signup.volume.40to200")}</option>
                <option value="200to1m">{t("signup.volume.200to1m")}</option>
                <option value="gt1m">{t("signup.volume.gt1m")}</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="invoicingPlatform">{t("signup.platform")}</Label>
              <Select id="invoicingPlatform" name="invoicingPlatform" defaultValue="stripe" className="bg-card">
                <option value="stripe">{t("signup.platform.stripe")}</option>
                <option value="quickbooks">{t("signup.platform.quickbooks")}</option>
                <option value="xero">{t("signup.platform.xero")}</option>
                <option value="other">{t("signup.platform.other")}</option>
              </Select>
            </div>
            <Button type="submit" className="w-full">{t("signup.submit")}</Button>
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
