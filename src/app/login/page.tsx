import { signInDemoAction } from "@/app/actions";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from "@/components/ui";
import { DEMO_EMAIL, DEMO_PASSWORD } from "@/auth";

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Sign in to ChargeRecover</CardTitle>
          <CardDescription>Local review build — use the pre-filled demo account.</CardDescription>
        </CardHeader>
        <CardContent>
          <form action={signInDemoAction} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email">Email</Label>
              <Input id="email" name="email" type="email" defaultValue={DEMO_EMAIL} readOnly className="bg-gray-50" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <Input id="password" name="password" type="password" defaultValue={DEMO_PASSWORD} readOnly className="bg-gray-50" />
            </div>
            <Button type="submit" className="w-full">Sign in with demo account</Button>
            <p className="text-center text-xs text-gray-400">Magic-link login ships with the live integration.</p>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
