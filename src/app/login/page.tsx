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
      <div className="absolute right-6 top-6"><LanguageToggle current={lang} /></div>
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>{t("login.title")}</CardTitle>
          <CardDescription>{t("login.desc")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form action={signInDemoAction} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email">{t("login.email")}</Label>
              <Input id="email" name="email" type="email" defaultValue={DEMO_EMAIL} readOnly className="bg-gray-50" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">{t("login.password")}</Label>
              <Input id="password" name="password" type="password" defaultValue={DEMO_PASSWORD} readOnly className="bg-gray-50" />
            </div>
            <Button type="submit" className="w-full">{t("login.submit")}</Button>
            <p className="text-center text-xs text-gray-400">{t("login.note")}</p>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
