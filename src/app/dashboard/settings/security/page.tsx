import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import Image from "next/image";
import { ShieldCheck } from "lucide-react";
import { eq, and } from "drizzle-orm";
import { changePasswordAction, deleteAccountAction, disableMfaAction, enableMfaAction, requestPasswordSetupCodeAction, revokeAllSessionsAction, setupMfaAction, startGoogleLinkAction, unlinkGoogleAction, verifyStepUpAction } from "@/app/actions";
import { getCurrentUser } from "@/lib/security/authz";
import { getMfaEnrollmentView } from "@/lib/security/mfa";
import { verifyToken } from "@/lib/crypto";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from "@/components/ui";
import { getLang } from "@/i18n";
import { db } from "@/db";
import { accounts } from "@/db/schema";
import { isGoogleOAuthConfigured } from "@/lib/security/google-oauth";
import { SettingsTabs } from "../settings-tabs";

export const dynamic = "force-dynamic";

const SECURITY_ERRORS: Record<string, { en: string; zh: string }> = {
  invalid_password: { en: "The current password is incorrect.", zh: "当前密码不正确。" },
  invalid_code: { en: "The verification code is invalid.", zh: "验证码无效。" },
  password_setup_code: { en: "Request a new email code and enter it to confirm password setup.", zh: "请重新获取邮箱验证码，并输入验证码以确认设置密码。" },
  rate_limited: { en: "Too many attempts. Please try again later.", zh: "尝试次数过多，请稍后重试。" },
  code_cooldown: { en: "Wait 60 seconds before requesting another code.", zh: "请等待 60 秒后再获取验证码。" },
  code_send_failed: { en: "The email could not be sent. Please try again later.", zh: "邮件发送失败，请稍后重试。" },
  set_password_first: { en: "Set a local password before deleting the account.", zh: "请先设置本地密码，再删除账户。" },
  google_unavailable: { en: "Google sign-in is not configured.", zh: "Google 登录尚未配置。" },
  google_not_linked: { en: "No Google account is linked.", zh: "当前未关联 Google 账号。" },
  google_unlink_last: { en: "Set a password before unlinking your only Google sign-in method.", zh: "解除唯一 Google 登录方式前，请先设置密码。" },
  google_link_failed: { en: "Google linking failed. Please try again.", zh: "Google 关联失败，请重试。" },
  google_email_mismatch: { en: "Use a Google account with the same verified email address.", zh: "请使用已验证邮箱与当前账户一致的 Google 账号。" },
  google_already_linked: { en: "That Google account is already linked to another user.", zh: "该 Google 账号已关联其他用户。" },
  weak_password: { en: "Password must be 12–128 characters.", zh: "密码长度需为 12–128 位。" },
  password_mismatch: { en: "Passwords do not match.", zh: "两次输入的密码不一致。" },
  active_subscription: { en: "Cancel the active subscription before deleting the account.", zh: "删除账户前请先取消有效订阅。" },
  admin_account_protected: { en: "The administrator account cannot be deleted from the product UI.", zh: "管理员账号不能通过产品界面删除。" },
  delete_confirmation: { en: "Type DELETE to confirm.", zh: "请输入 DELETE 确认。" },
};

export default async function SecuritySettingsPage({ searchParams }: { searchParams: Promise<{ setup?: string; recovery?: string; disabled?: string; error?: string; stepup?: string; google?: string; passwordCode?: string }> }) {
  const current = await getCurrentUser();
  if (!current) redirect("/login");
  const sp = await searchParams;
  const lang = await getLang();
  const zh = lang === "zh";
  const enrollment = await getMfaEnrollmentView(current.user.id, current.user.email);
  const cookieStore = await cookies();
  const recovery = verifyToken<{ codes?: string[] }>(cookieStore.get("cr_mfa_recovery")?.value ?? "");
  const [googleAccount] = await db.select({ id: accounts.id }).from(accounts).where(and(
    eq(accounts.userId, current.user.id),
    eq(accounts.provider, "google"),
  )).limit(1);
  const googleEnabled = isGoogleOAuthConfigured();
  const hasPassword = Boolean(current.user.passwordHash);
  const error = sp.error ? SECURITY_ERRORS[sp.error] : undefined;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{zh ? "账号安全" : "Account security"}</h1>
        <p className="text-sm text-muted-foreground">{zh ? "密码、两步验证和会话管理。" : "Password, two-step verification and session management."}</p>
      </div>
      <SettingsTabs active="security" />

      {sp.recovery === "1" && recovery?.codes && (
        <Card className="border-warning/30 bg-warning/5">
          <CardHeader><CardTitle>{zh ? "保存恢复码" : "Save your recovery codes"}</CardTitle><CardDescription>{zh ? "这些代码只显示一次，请离线保存。" : "These codes are shown only once. Store them offline."}</CardDescription></CardHeader>
          <CardContent><div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-card p-4 font-mono text-sm">{recovery.codes.map((code) => <span key={code}>{code}</span>)}</div></CardContent>
        </Card>
      )}
      {sp.disabled && <p className="rounded-lg border border-success/25 bg-success/10 p-3 text-sm text-success">{zh ? "两步验证已关闭。" : "Two-step verification disabled."}</p>}
      {sp.stepup === "ok" && <p className="rounded-lg border border-success/25 bg-success/10 p-3 text-sm text-success">{zh ? "敏感操作验证已完成，请返回刚才的操作重试。" : "Sensitive-action verification completed. Return to the previous action and try again."}</p>}
      {sp.google === "linked" && <p className="rounded-lg border border-success/25 bg-success/10 p-3 text-sm text-success">{zh ? "Google 账号已关联。" : "Google account linked."}</p>}
      {sp.google === "unlinked" && <p className="rounded-lg border border-success/25 bg-success/10 p-3 text-sm text-success">{zh ? "Google 账号已解除关联。" : "Google account unlinked."}</p>}
      {error && <p className="rounded-lg border border-destructive/25 bg-destructive/10 p-3 text-sm text-destructive">{zh ? error.zh : error.en}</p>}
      {sp.passwordCode === "sent" && <p role="status" className="rounded-lg border border-success/25 bg-success/10 p-3 text-sm text-success">{zh ? "验证码已发送至账户邮箱，有效期 10 分钟。" : "A code was sent to your account email. It expires in 10 minutes."}</p>}

      {sp.stepup === "1" && current.user.mfaEnabled && (
        <Card className="border-primary/30 bg-primary/5">
          <CardHeader>
            <CardTitle>{zh ? "确认敏感操作" : "Confirm sensitive action"}</CardTitle>
            <CardDescription>{zh ? "输入身份验证器中的验证码。验证有效期为 15 分钟。" : "Enter the code from your authenticator. Verification remains valid for 15 minutes."}</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={verifyStepUpAction} className="flex max-w-md flex-wrap items-end gap-3">
              <div className="min-w-40 flex-1"><Label>{zh ? "验证码" : "Verification code"}</Label><Input name="code" inputMode="numeric" autoComplete="one-time-code" required /></div>
              <Button type="submit">{zh ? "验证" : "Verify"}</Button>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle>{zh ? "Google 登录" : "Google sign-in"}</CardTitle><CardDescription>{zh ? "关联或解除 Google 身份。关联要求邮箱已验证且与当前账户完全一致。" : "Link or unlink Google. Linking requires the same verified email as this account."}</CardDescription></CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            {googleAccount ? (zh ? "已关联 Google。" : "Google is linked.") : (zh ? "尚未关联 Google。" : "Google is not linked.")}
          </p>
          {googleAccount ? (
            <form action={unlinkGoogleAction}><Button type="submit" variant="outline">{zh ? "解除关联" : "Unlink Google"}</Button></form>
          ) : googleEnabled ? (
            <form action={startGoogleLinkAction}><Button type="submit" variant="outline">{zh ? "关联 Google" : "Link Google"}</Button></form>
          ) : (
            <span className="text-xs text-muted-foreground">{zh ? "Google 登录尚未配置。" : "Google sign-in is not configured."}</span>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{hasPassword ? (zh ? "修改密码" : "Change password") : (zh ? "设置本地密码" : "Set a local password")}</CardTitle><CardDescription>{zh ? "设置或修改后会退出所有设备，需要重新登录。" : "Setting or changing it signs you out on every device."}</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          {!hasPassword && <div className="space-y-3">
            <p className="text-sm text-muted-foreground">{zh ? "首次设置密码需要验证你能访问账户邮箱。" : "Verify access to your account email before setting your first password."}</p>
            <form action={requestPasswordSetupCodeAction}><Button type="submit" variant="outline">{zh ? "发送邮箱验证码" : "Send email verification code"}</Button></form>
          </div>}
          <form action={changePasswordAction} className="grid max-w-xl gap-3 sm:grid-cols-2">
            {hasPassword && <div className="sm:col-span-2"><Label>{zh ? "当前密码" : "Current password"}</Label><Input name="currentPassword" type="password" required autoComplete="current-password" /></div>}
            {!hasPassword && <div className="sm:col-span-2"><Label htmlFor="password-setup-code">{zh ? "邮箱验证码" : "Email verification code"}</Label><Input id="password-setup-code" name="passwordSetupCode" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="one-time-code" /></div>}
            <div><Label>{zh ? "新密码" : "New password"}</Label><Input name="password" type="password" minLength={12} maxLength={128} required autoComplete="new-password" /></div>
            <div><Label>{zh ? "确认新密码" : "Confirm new password"}</Label><Input name="confirmPassword" type="password" minLength={12} maxLength={128} required autoComplete="new-password" /></div>
            <div className="sm:col-span-2"><Button type="submit">{hasPassword ? (zh ? "更新密码" : "Update password") : (zh ? "设置密码" : "Set password")}</Button></div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="size-4" />{zh ? "两步验证" : "Two-step verification"}</CardTitle><CardDescription>{zh ? "使用 TOTP 身份验证器和一次性恢复码保护账号。" : "Protect your account with a TOTP authenticator and one-time recovery codes."}</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          {current.user.mfaEnabled ? (
            <>
              <p className="text-sm text-success">{zh ? "两步验证已启用。" : "Two-step verification is enabled."}</p>
              <form action={disableMfaAction} className="grid max-w-xl gap-3 sm:grid-cols-2">
                {hasPassword && <div><Label>{zh ? "当前密码" : "Current password"}</Label><Input name="password" type="password" required /></div>}
                <div><Label>{zh ? "当前验证码" : "Current code"}</Label><Input name="code" inputMode="numeric" required /></div>
                <div className="sm:col-span-2"><Button type="submit" variant="destructive">{zh ? "关闭两步验证" : "Disable two-step verification"}</Button></div>
              </form>
            </>
          ) : enrollment && (sp.setup === "1" || enrollment) ? (
            <div className="grid gap-5 md:grid-cols-[240px_1fr]">
              <Image src={enrollment.qrDataUrl} alt={zh ? "TOTP 二维码" : "TOTP QR code"} width={240} height={240} unoptimized className="rounded-xl border border-border bg-white p-2" />
              <form action={enableMfaAction} className="space-y-3">
                <p className="text-sm text-muted-foreground">{zh ? "使用身份验证器扫描二维码，然后输入 6 位验证码。" : "Scan the QR code with your authenticator, then enter the 6-digit code."}</p>
                <div><Label>{zh ? "验证码" : "Verification code"}</Label><Input name="code" inputMode="numeric" required /></div>
                <Button type="submit">{zh ? "启用两步验证" : "Enable two-step verification"}</Button>
              </form>
            </div>
          ) : (
            <form action={setupMfaAction}><Button type="submit" variant="outline">{zh ? "设置两步验证" : "Set up two-step verification"}</Button></form>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{zh ? "会话管理" : "Session management"}</CardTitle><CardDescription>{zh ? "撤销所有设备上的登录状态。" : "Revoke sign-in sessions on all devices."}</CardDescription></CardHeader>
        <CardContent><form action={revokeAllSessionsAction}><Button type="submit" variant="outline">{zh ? "退出所有设备" : "Sign out of all devices"}</Button></form></CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{zh ? "你的数据" : "Your data"}</CardTitle><CardDescription>{zh ? "导出账户数据，或永久删除账户及其工作区数据。" : "Export your account data, or permanently delete your account and workspace data."}</CardDescription></CardHeader>
        <CardContent className="space-y-5">
          <a href="/api/account/export"><Button type="button" variant="outline">{zh ? "下载账户数据 (JSON)" : "Download account data (JSON)"}</Button></a>
          {hasPassword ? <form action={deleteAccountAction} className="grid max-w-xl gap-3 border-t border-border pt-5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <p className="text-sm font-medium text-destructive">{zh ? "永久删除账户" : "Delete account permanently"}</p>
              <p className="text-xs text-muted-foreground">{zh ? "输入 DELETE 确认。若仍有有效订阅，请先在账单门户中取消。" : "Type DELETE to confirm. Cancel any active subscription in the billing portal first."}</p>
            </div>
            <div><Label>{zh ? "当前密码" : "Current password"}</Label><Input name="password" type="password" required autoComplete="current-password" /></div>
            <div><Label>{zh ? "确认文本" : "Confirmation"}</Label><Input name="confirmation" required autoComplete="off" /></div>
            <div className="sm:col-span-2"><Button type="submit" variant="destructive">{zh ? "永久删除账户" : "Delete account permanently"}</Button></div>
          </form> : <p className="rounded-lg border border-warning/25 bg-warning/10 p-3 text-sm text-warning">{zh ? "请先在上方设置本地密码，再永久删除账户。" : "Set a local password above before permanently deleting the account."}</p>}
        </CardContent>
      </Card>
    </div>
  );
}
