import Link from "next/link";
import { Zap } from "lucide-react";
import { signInDemoAction } from "@/app/actions";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from "@/components/ui";
import { LanguageToggle } from "@/components/language-toggle";
import { getLang, createT } from "@/i18n";
import { DEMO_EMAIL, DEMO_PASSWORD } from "@/auth";

export default async function LoginPage() {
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
          <form action={signInDemoAction} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email">{t("login.email")}</Label>
              <Input id="email" name="email" type="email" defaultValue={DEMO_EMAIL} readOnly className="bg-muted" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">{t("login.password")}</Label>
              <Input id="password" name="password" type="password" defaultValue={DEMO_PASSWORD} readOnly className="bg-muted" />
            </div>
            <Button type="submit" className="w-full">{t("login.submit")}</Button>
            <p className="text-center text-xs text-muted-foreground">{t("login.note")}</p>
            <p className="text-center text-xs text-muted-foreground">
              <Link href="/signup" className="font-medium text-primary hover:underline">Start a 14-day free trial →</Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
