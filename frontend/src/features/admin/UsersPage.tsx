import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { KeyRound, Plus, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Field, Switch } from "@/components/shared/Field";
import { Modal } from "@/components/shared/Modal";
import { PageHeader } from "@/components/shared/PageHeader";
import { EmptyState, LoadError, TableSkeleton } from "@/components/shared/PageSkeletons";
import { useSessionUser } from "@/features/auth/api";
import { api, errorMessage } from "@/lib/api";
import { usersKey, useUsers, type UserRow } from "./api";

function UserDialog({
  user,
  open,
  onClose,
}: {
  user: UserRow | null;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const me = useSessionUser();
  const [name, setName] = useState(user?.name ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [isAdmin, setIsAdmin] = useState(user?.isAdmin ?? false);
  const [isActive, setIsActive] = useState(user?.isActive ?? true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const self = user?.id === me.id;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (user) {
        await api(`/users/${user.id}`, { method: "PATCH", body: { name, isAdmin, isActive } });
        toast.success("User updated");
      } else {
        const created = await api<{ inviteSent: boolean }>("/users", {
          method: "POST",
          body: { name, email, isAdmin },
        });
        if (created.inviteSent) toast.success(`Invite sent to ${email}`);
        else toast.error("Account created, but the invite email failed. Use Resend invite.");
      }
      await queryClient.invalidateQueries({ queryKey: usersKey });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  // Resend the invite, or email a link to choose a new password
  async function sendLink(kind: "resend-invite" | "send-password-reset") {
    if (!user) return;
    setBusy(true);
    try {
      const res = await api<{ inviteSent?: boolean; sent?: boolean }>(`/users/${user.id}/${kind}`, {
        method: "POST",
      });
      if (res.inviteSent ?? res.sent)
        toast.success(
          kind === "resend-invite"
            ? "Invite sent again"
            : `Password reset link sent to ${user.email}`
        );
      else toast.error("The email could not be sent. Try again.");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={user ? `Edit ${user.name}` : "Invite a user"}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Name">
          <Input required value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        {user ? (
          <p className="text-sm text-muted-foreground">{user.email}</p>
        ) : (
          <Field label="Email" hint="They get an email with a link to choose their own password.">
            <Input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
        )}
        <Switch checked={isAdmin} disabled={self} onChange={setIsAdmin} label="Administrator" />
        {user && (
          <Switch
            checked={isActive}
            disabled={self}
            onChange={setIsActive}
            label="Active (can sign in)"
          />
        )}
        {user && user.isActive && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3 text-sm">
            <span className="text-muted-foreground">
              {user.invited ? "Hasn't accepted the invite yet." : "Forgot their password?"}
            </span>
            {user.invited ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => sendLink("resend-invite")}
              >
                <Send /> Resend invite
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => sendLink("send-password-reset")}
              >
                <KeyRound /> Send password reset link
              </Button>
            )}
          </div>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {user ? (
              "Save"
            ) : (
              <>
                <Send /> Send invite
              </>
            )}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function UsersPage() {
  const users = useUsers();
  const [editing, setEditing] = useState<UserRow | "new" | null>(null);

  return (
    <>
      <PageHeader
        title="Users"
        description="Invite people by email; they choose their own password."
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus /> Invite user
          </Button>
        }
      />
      <main className="flex-1 px-4 py-6 sm:px-8">
        {users.isError ? (
          <LoadError error={users.error} onRetry={() => users.refetch()} />
        ) : !users.data ? (
          <TableSkeleton rows={5} cols={4} />
        ) : !users.data.length ? (
          <EmptyState title="No users" />
        ) : (
          <Card className="divide-y divide-border">
            {users.data.map((u) => (
              <button
                key={u.id}
                className="flex w-full flex-wrap items-center gap-2 px-4 py-3 text-left hover:bg-accent/50"
                onClick={() => setEditing(u)}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{u.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{u.email}</p>
                </div>
                {u.isAdmin && (
                  <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold">
                    Admin
                  </span>
                )}
                {u.invited && u.isActive && (
                  <span className="rounded-full bg-warning/20 px-2 py-0.5 text-xs font-semibold">
                    Invited
                  </span>
                )}
                {u.mustChangePassword && !u.invited && (
                  <span className="rounded-full bg-secondary px-2 py-0.5 text-xs">
                    Temporary password
                  </span>
                )}
                {!u.isActive && (
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                    Deactivated
                  </span>
                )}
              </button>
            ))}
          </Card>
        )}
      </main>
      {editing && (
        <UserDialog
          key={editing === "new" ? "new" : editing.id}
          user={editing === "new" ? null : editing}
          open
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
