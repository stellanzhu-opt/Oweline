import Link from "next/link";
import { redirect } from "next/navigation";
import { BrandMark } from "@/components/brand-logo";
import { acceptLegalSetAction, signOutAction } from "@/app/actions";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui";
import { LanguageToggle } from "@/components/language-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { getLang, createT } from "@/i18n";
import { LEGAL_DOCS, LEGAL_KINDS } from "@/content/legal";
import { LEGAL_SET_VERSION, hasAcceptedLegalSet } from "@/lib/legal/version";
import { getCurrentUser } from "@/lib/security/authz";

export const metadata = { robots: { index: false, follow: false } };

export default async function LegalAcceptGatePage() {
  const current = await getCurrentUser();
  if (!current) redirect("/login");
  if (await hasAcceptedLegalSet(current.user.id!)) redirect("/dashboard");

  const lang = await getLang();
  const t = createT(lang);
  const zh = lang === "zh";

  return (
    <main className="relative flex min-h-screen items-center justify-center px-6 pb-10 pt-24">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[36rem] bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,hsl(var(--primary)/0.14),transparent_70%)]" />
      <div className="absolute right-6 top-6 z-10 flex items-center gap-2"><LanguageToggle current={lang} /><ThemeToggle label={zh ? "切换明暗主题" : "Toggle light and dark theme"} /></div>
      <Card className="relative w-full max-w-lg shadow-md">
        <CardHeader className="items-center text-center">
          <BrandMark className="mb-2 size-11 shadow-md" />
          <CardTitle className="text-lg">{zh ? "法律文档已更新" : "Our legal documents have been updated"}</CardTitle>
          <CardDescription>
            {zh
              ? `在继续使用 Oweline 之前，请阅读并确认更新后的文档（版本 ${LEGAL_SET_VERSION}）。你此前接受的版本记录仍完整保留。`
              : `Before continuing to use Oweline, please review and confirm the updated documents (version ${LEGAL_SET_VERSION}). Your previous acceptance records remain intact.`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {LEGAL_KINDS.map((kind) => {
              const doc = LEGAL_DOCS[kind][lang];
              return (
                <Link key={kind} href={`/${kind}`} target="_blank" rel="noopener noreferrer"
                  className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-sm transition-colors hover:border-primary/40">
                  <span className="font-medium">{doc.title}</span>
                  <span className="text-xs text-muted-foreground">{doc.updated}</span>
                </Link>
              );
            })}
          </div>
          <form action={acceptLegalSetAction} className="mt-5 space-y-4">
            <input type="hidden" name="locale" value={lang} />
            <label className="flex items-start gap-2 text-xs text-muted-foreground">
              <input type="checkbox" name="acceptLegal" className="mt-0.5 h-4 w-4 shrink-0 rounded border-input" required />
              <span>
                {zh
                  ? "我同意更新后的服务条款（包含数据处理协议、可接受使用政策与退款政策），并已知悉更新后的隐私政策。"
                  : "I agree to the updated Terms of Service (including the Data Processing Addendum, Acceptable Use Policy and Refund Policy), and I acknowledge the updated Privacy Policy."}
              </span>
            </label>
            <Button type="submit" className="w-full">{zh ? "确认并继续" : "Confirm and continue"}</Button>
          </form>
          <div className="mt-5 border-t border-border pt-4 text-center text-xs text-muted-foreground">
            <p>{zh ? "如不接受更新后的文档，你可以选择：" : "If you do not accept the updated documents, you may:"}</p>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
              <a href="/api/account/export" className="font-medium text-primary hover:underline">{zh ? "导出我的数据" : "Export my data"}</a>
              <Link href="/dashboard/settings/security" className="font-medium text-primary hover:underline">{zh ? "删除账号" : "Delete account"}</Link>
              <form action={signOutAction}>
                <button type="submit" className="font-medium text-muted-foreground hover:underline">{t("common.signOut")}</button>
              </form>
            </div>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
