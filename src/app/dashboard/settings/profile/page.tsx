import { eq } from "drizzle-orm";
import { db } from "@/db";
import { accounts } from "@/db/schema";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui";
import { getLang } from "@/i18n";
import { requireVerifiedUser } from "@/lib/security/authz";
import { SettingsTabs } from "../settings-tabs";
import { ProfileForm } from "./profile-form";

export const dynamic = "force-dynamic";

export default async function ProfileSettingsPage() {
  const current = await requireVerifiedUser();
  const zh = (await getLang()) === "zh";
  const linked = await db.select({ provider: accounts.provider }).from(accounts).where(eq(accounts.userId, current.user.id));
  const methods = [
    current.user.passwordHash ? (zh ? "密码" : "Password") : null,
    linked.some((account) => account.provider === "google") ? "Google" : null,
    current.user.emailVerifiedAt ? (zh ? "邮箱验证码" : "Email code") : null,
  ].filter(Boolean);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{zh ? "个人资料" : "Profile"}</h1>
        <p className="text-sm text-muted-foreground">{zh ? "管理显示名，查看账户登录信息。" : "Manage your display name and view your sign-in information."}</p>
      </div>
      <SettingsTabs active="profile" />
      <Card>
        <CardHeader><CardTitle>{zh ? "显示名" : "Display name"}</CardTitle><CardDescription>{zh ? "此名称属于你的个人账户。" : "This name belongs to your personal account."}</CardDescription></CardHeader>
        <CardContent><ProfileForm initialName={current.user.name} zh={zh} /></CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>{zh ? "账户信息" : "Account information"}</CardTitle><CardDescription>{zh ? "以下登录信息仅供查看。密码和两步验证请前往账号安全。" : "Sign-in information is read-only. Manage your password and two-step verification under Account security."}</CardDescription></CardHeader>
        <CardContent>
          <dl className="grid gap-4 text-sm sm:grid-cols-[160px_1fr]">
            <dt className="text-muted-foreground">{zh ? "邮箱" : "Email"}</dt><dd data-testid="profile-email" className="break-all">{current.user.email}</dd>
            <dt className="text-muted-foreground">{zh ? "邮箱验证" : "Email verification"}</dt><dd>{current.user.emailVerifiedAt ? (zh ? "已验证" : "Verified") : (zh ? "未验证" : "Not verified")}</dd>
            <dt className="text-muted-foreground">{zh ? "登录方式" : "Sign-in methods"}</dt><dd>{methods.join(zh ? "、" : ", ")}</dd>
          </dl>
        </CardContent>
      </Card>
    </div>
  );
}
