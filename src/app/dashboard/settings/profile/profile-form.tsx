"use client";

import { useActionState, useState } from "react";
import { updateDisplayNameAction } from "@/app/actions";
import { Button, Input, Label } from "@/components/ui";

export function ProfileForm({ initialName, zh }: { initialName: string | null; zh: boolean }) {
  const [name, setName] = useState(initialName ?? "");
  const [state, action, pending] = useActionState(updateDisplayNameAction, { error: null, saved: false });
  return (
    <form action={action} className="max-w-xl space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="profile-name">{zh ? "显示名" : "Display name"}</Label>
        <Input id="profile-name" name="name" value={name} onChange={(event) => setName(event.target.value)} maxLength={160} autoComplete="name" aria-describedby="profile-name-hint" />
        <p id="profile-name-hint" className="text-xs text-muted-foreground">{zh ? "最多 80 个字符；留空可清除显示名。" : "Up to 80 characters. Leave blank to clear your display name."}</p>
      </div>
      {state.error && <p role="alert" className="text-sm text-destructive">{zh ? "显示名最多 80 个字符，不能包含控制字符。" : "Use up to 80 characters without control characters."}</p>}
      {state.saved && <p role="status" className="text-sm text-success">{zh ? "个人资料已保存。" : "Profile saved."}</p>}
      <Button type="submit" disabled={pending}>{pending ? (zh ? "保存中…" : "Saving…") : (zh ? "保存显示名" : "Save display name")}</Button>
    </form>
  );
}
