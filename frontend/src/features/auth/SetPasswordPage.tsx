import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/shared/Field";
import { PasswordInput } from "@/components/shared/PasswordInput";
import { api, errorMessage } from "@/lib/api";
import { AuthLayout } from "./LoginPage";

// Opened from an emailed link: accept an invite, or choose a new password
export function SetPasswordPage({ mode }: { mode: "invite" | "reset" }) {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 12) return setError("The password must be at least 12 characters.");
    if (password !== confirm) return setError("The passwords don't match.");
    setBusy(true);
    setError(null);
    try {
      await api(mode === "invite" ? "/auth/invite/accept" : "/auth/password/reset", {
        method: "POST",
        body: { token, password },
      });
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const card = "space-y-4 rounded-lg border border-border bg-card p-6";

  if (!token)
    return (
      <AuthLayout>
        <div className={card}>
          <p className="text-sm">
            This link is incomplete. Open it again from the email, or ask an administrator for a new
            one.
          </p>
        </div>
      </AuthLayout>
    );

  if (done)
    return (
      <AuthLayout>
        <div className={card}>
          <h1 className="font-display text-lg font-bold">
            {mode === "invite" ? "You're all set" : "Password changed"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {mode === "invite"
              ? "Your account is ready. Sign in with your email and the password you chose."
              : "Sign in with your new password. Any other devices were signed out."}
          </p>
          <Button asChild className="w-full">
            <Link to="/login">Go to sign in</Link>
          </Button>
        </div>
      </AuthLayout>
    );

  return (
    <AuthLayout>
      <form onSubmit={submit} className={card}>
        <div>
          <h1 className="font-display text-lg font-bold">
            {mode === "invite" ? "Choose your password" : "Choose a new password"}
          </h1>
          <p className="text-sm text-muted-foreground">At least 12 characters.</p>
        </div>
        <Field label="Password">
          <PasswordInput
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <Field label="Repeat password">
          <PasswordInput
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </Field>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? "Saving..." : mode === "invite" ? "Create my account" : "Save password"}
        </Button>
      </form>
    </AuthLayout>
  );
}
