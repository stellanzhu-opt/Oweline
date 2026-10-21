import Link from "next/link";
import { Zap } from "lucide-react";
import { signInCredentialsAction, signInDemoAction } from "@/app/actions";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from "@/components/ui";
import { LanguageToggle } from "@/components/language-toggle";
import { getLang, createT } from "@/i18n";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  const lang = await getLang();
  const t = createT(lang);
  return (
    <main className="relative flex min-h-screen items-center justify-center px-6">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[36rem] bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,#e0e7ff,transparent_70%)]" />
      <div className="absolute right-6 top-6 z-10"><LanguageToggle current={lang} /></div>
      <Card className="relative w-full max-w-sm shadow-md">
        <CardHeader className="items-center text-center">
          <span className="mb-2 flex size-11 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-indigo-700 text-white shadow-md [&_svg]:size-5"><Zap /></span>
          <CardTitle className="text-lg">{t("login.title")}</CardTitle>
          <CardDescription>{t("login.desc")}</CardDescription>
        </CardHeader>
        <CardContent>
          {sp.error === "credentials" && (
            <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{t("login.errorCredentials")}</p>
          )}
          <form action={signInCredentialsAction} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email">{t("login.email")}</Label>
              <Input id="email" name="email" type="email" required autoComplete="email" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">{t("login.password")}</Label>
              <Input id="password" name="password" type="password" required autoComplete="current-password" />
            </div>
            <Button type="submit" className="w-full">{t("login.submit")}</Button>
          </form>
          <form action={signInDemoAction} className="mt-3">
            <Button type="submit" variant="outline" className="w-full">{t("login.demoBtn")}</Button>
          </form>
          <p className="mt-3 text-center text-xs text-muted-foreground">{t("login.note")}</p>
          <p className="mt-1 text-center text-xs text-muted-foreground">
            <Link href="/signup" className="font-medium text-primary hover:underline">Start a 14-day free trial →</Link>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}