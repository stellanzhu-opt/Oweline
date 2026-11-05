import Link from "next/link";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { BrandMark } from "@/components/brand-logo";
import { completeGoogleSignupAction, completeSignupAction } from "@/app/actions";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, Select } from "@/components/ui";
import { LanguageToggle } from "@/components/language-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { getLang, createT } from "@/i18n";
import { LEGAL_SET_VERSION } from "@/lib/legal/version";
import { getPendingOAuth } from "@/lib/security/google-oauth";

const ERRORS: Record<string, { en: string; zh: string }> = {
  weak_password: { en: "Password must be 12–128 characters.", zh: "密码长度需为 12–128 位。" },
  common_password: { en: "That password is too common. Choose another.", zh: "该密码过于常见，请更换。" },
  password_mismatch: { en: "Passwords do not match.", zh: "两次输入的密码不一致。" },
  missing_brand: { en: "Enter your brand name.", zh: "请填写品牌名。" },
  terms_required: { en: "Accept the Terms and Privacy Policy to continue.", zh: "请先同意服务条款与隐私政策。" },
  legal_stale: { en: "The legal documents were just updated. Please refresh and try again.", zh: "法律文档刚刚更新，请刷新页面后重试。" },
  signup_unavailable: { en: "We could not create the account. Try again.", zh: "账号创建失败，请重试。" },
};

export default async function SignupCompletePage({ searchParams }: { searchParams: Promise<{ error?: string; oauth?: string }> }) {
  const sp = await searchParams;
  const lang = await getLang();
  const t = createT(lang);
  const zh = lang === "zh";
  const ticket = (await cookies()).get("cr_signup_ticket")?.value;
  const pending = await getPendingOAuth();
  const googleSignup = pending?.kind === "signup";
  if (sp.oauth === "1" && !googleSignup) redirect("/login?error=google_pending");
  if (!googleSignup && pending) redirect("/login?error=google_pending");
  if (!googleSignup && !ticket) redirect("/signup");
  const error = sp.error ? ERRORS[sp.error] : undefined;
  const action = googleSignup ? completeGoogleSignupAction : completeSignupAction;

  return (
    <main className="relative flex min-h-screen items-center justify-center px-6 pb-10 pt-24">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[36rem] bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,hsl(var(--primary)/0.14),transparent_70%)]" />
      <div className="absolute right-6 top-6 z-10 flex items-center gap-2"><LanguageToggle current={lang} /><ThemeToggle label={zh ? "切换明暗主题" : "Toggle light and dark theme"} /></div>
      <Card className="relative w-full max-w-md shadow-md">
        <CardHeader className="items-center text-center">
          <BrandMark className="mb-2 size-11 shadow-md" />
          <CardTitle className="text-lg">{googleSignup ? (zh ? "完成 Google 注册" : "Finish Google sign-up") : (zh ? "完成你的工作区" : "Finish your workspace")}</CardTitle>
          <CardDescription>
            {googleSignup
              ? (zh ? `${pending.email} 已由 Google 验证。填写组织信息并同意条款后即可开始 14 天试用。` : `${pending.email} is verified by Google. Add your organization details and accept the terms to start the 14-day trial.`)
              : (zh ? "邮箱已验证。设置密码与组织信息后即可开始 14 天试用。" : "Your email is verified. Set a password and your organization to start the 14-day trial.")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {error && <p className="mb-4 rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-warning">{zh ? error.zh : error.en}</p>}
          <form action={action} className="space-y-4">
            {!googleSignup && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="password">{t("signup.password")}</Label>
                  <Input id="password" name="password" type="password" minLength={12} maxLength={128} required autoComplete="new-password" className="bg-card" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="confirmPassword">{t("signup.confirmPassword")}</Label>
                  <Input id="confirmPassword" name="confirmPassword" type="password" minLength={12} maxLength={128} required autoComplete="new-password" className="bg-card" />
                </div>
              </>
            )}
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
            <label className="flex items-start gap-2 text-xs text-muted-foreground">
              <input type="checkbox" name="acceptTerms" className="mt-0.5 h-4 w-4 shrink-0 rounded border-input" required />
              <span>
                {zh
                  ? "我同意"
                  : "I agree to the"}{" "}
                <Link href="/terms" target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">{zh ? "服务条款" : "Terms of Service"}</Link>
                {zh ? "（包含" : " (including the"}{" "}
                <Link href="/dpa" target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">{zh ? "数据处理协议" : "Data Processing Addendum"}</Link>
                {"、"}
                <Link href="/aup" target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">{zh ? "可接受使用政策" : "Acceptable Use Policy"}</Link>
                {" "}
                {zh ? "与" : "and"}{" "}
                <Link href="/refund" target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">{zh ? "退款政策" : "Refund Policy"}</Link>
                {zh ? "），并已知悉" : "), and I acknowledge the"}{" "}
                <Link href="/privacy" target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">{zh ? "隐私政策" : "Privacy Policy"}</Link>
                {zh ? "。" : "."}
              </span>
            </label>
            <input type="hidden" name="legalSetVersion" value={LEGAL_SET_VERSION} />
            <input type="hidden" name="locale" value={lang} />
            <Button type="submit" className="w-full">{zh ? "创建账号并开始试用" : "Create account and start trial"}</Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
