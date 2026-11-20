import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/shared/Field";
import { PasswordInput } from "@/components/shared/PasswordInput";
import { PageHeader } from "@/components/shared/PageHeader";
import { errorMessage } from "@/lib/api";
import { useAuthActions } from "./api";
import { AuthLayout } from "./LoginPage";

// forced: shown instead of the app until a temporary password is replaced
export function ChangePasswordPage({ forced = false }: { forced?: boolean }) {
  const { changePassword, logout } = useAuthActions();
  const navigate = useNavigate();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (next.length < 12) return setError("The new password must be at least 12 characters.");
    if (next !== confirm) return setError("The new passwords don't match.");
    setBusy(true);
    setError(null);
    try {
      await changePassword(current, next);
      toast.success("Password changed. Other devices were signed out.");
      if (!forced) navigate("/projects");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const form = (
    <form onSubmit={submit} className="space-y-4 rounded-lg border border-border bg-card p-6">
      {forced && (
        <div>
          <h1 className="font-display text-lg font-bold">Choose your own password</h1>
          <p className="text-sm text-muted-foreground">
            You signed in with a temporary password. Replace it to continue.
          </p>
        </div>
      )}
      <Field label={forced ? "Temporary password" : "Current password"}>
        <PasswordInput
          autoComplete="current-password"
          required
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
      </Field>
      <Field label="New password" hint="At least 12 characters.">
        <PasswordInput
          autoComplete="new-password"
          required
          value={next}
          onChange={(e) => setNext(e.target.value)}
        />
      </Field>
      <Field label="Repeat new password">
        <PasswordInput
          autoComplete="new-password"
          required
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
      </Field>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <Button type="submit" className="w-full" disabled={busy}>
        {busy ? "Saving..." : "Change password"}
      </Button>
      {forced && (
        <Button type="button" variant="ghost" className="w-full" onClick={() => logout()}>
          Sign out
        </Button>
      )}
    </form>
  );

  if (forced) return <AuthLayout>{form}</AuthLayout>;
  return (
    <>
      <PageHeader
        title="Change password"
        description="Changing it signs you out on every other device."
      />
      <main className="max-w-md px-4 py-6 sm:px-8">{form}</main>
    </>
  );
}
