import { useState } from "react";
import { useParams } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useConfirm } from "@/components/shared/ConfirmDialog";
import { Field, NativeSelect, Switch } from "@/components/shared/Field";
import { ImagePicker } from "@/components/shared/ImagePicker";
import { Modal } from "@/components/shared/Modal";
import { PageHeader } from "@/components/shared/PageHeader";
import { LoadError, TableSkeleton } from "@/components/shared/PageSkeletons";
import { TopBarTitle } from "@/components/shared/TopBarTitle";
import { useSessionUser } from "@/features/auth/api";
import { api, errorMessage, qs } from "@/lib/api";
import { ROLE_LABELS, ROLES, type Role } from "@/lib/domain";
import {
  keys,
  uploadProjectImage,
  STAMP_POSITIONS,
  useMembers,
  useProject,
  type Project,
  type StampPosition,
} from "./api";

function AddMemberDialog({
  projectId,
  open,
  onClose,
}: {
  projectId: string;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [q, setQ] = useState("");
  const [role, setRole] = useState<Role>("viewer");
  const results = useQuery({
    queryKey: ["user-search", projectId, q],
    queryFn: () =>
      api<{ id: string; name: string; email: string }[]>(
        `/projects/${projectId}/user-search${qs({ q })}`
      ),
    enabled: open,
  });

  async function add(userId: string, name: string) {
    try {
      await api(`/projects/${projectId}/members/${userId}`, { method: "PUT", body: { role } });
      await queryClient.invalidateQueries({ queryKey: keys.members(projectId) });
      toast.success(`${name} added as ${ROLE_LABELS[role]}`);
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Add member">
      <div className="space-y-4">
        <Field label="Role">
          <NativeSelect value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Find a person">
          <Input
            autoFocus
            placeholder="Name or email"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </Field>
        <ul className="max-h-64 divide-y divide-border overflow-y-auto rounded-md border border-border">
          {results.data?.map((u) => (
            <li key={u.id}>
              <button
                className="w-full px-3 py-2.5 text-left hover:bg-accent"
                onClick={() => add(u.id, u.name)}
              >
                <p className="text-sm font-semibold">{u.name}</p>
                <p className="text-xs text-muted-foreground">{u.email}</p>
              </button>
            </li>
          ))}
          {results.data?.length === 0 && (
            <li className="px-3 py-4 text-sm text-muted-foreground">
              No one found. An admin creates accounts.
            </li>
          )}
        </ul>
      </div>
    </Modal>
  );
}

export function ProjectSettingsPage() {
  const { projectId = "" } = useParams();
  const user = useSessionUser();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const project = useProject(projectId);
  const members = useMembers(projectId);
  const [adding, setAdding] = useState(false);

  async function save(body: Partial<Project>) {
    try {
      await api(`/projects/${projectId}`, { method: "PATCH", body });
      await queryClient.invalidateQueries({ queryKey: keys.project(projectId) });
      await queryClient.invalidateQueries({ queryKey: keys.projects });
      toast.success("Saved");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function changeImage(file: File) {
    try {
      await uploadProjectImage(projectId, file);
      await queryClient.invalidateQueries({ queryKey: keys.project(projectId) });
      await queryClient.invalidateQueries({ queryKey: keys.projects });
      toast.success("Picture saved");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function removeImage() {
    try {
      await api(`/projects/${projectId}/image`, { method: "DELETE" });
      await queryClient.invalidateQueries({ queryKey: keys.project(projectId) });
      await queryClient.invalidateQueries({ queryKey: keys.projects });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function putMember(userId: string, body: { role?: Role; notify?: boolean }) {
    try {
      await api(`/projects/${projectId}/members/${userId}`, { method: "PUT", body });
      await queryClient.invalidateQueries({ queryKey: keys.members(projectId) });
      await queryClient.invalidateQueries({ queryKey: keys.project(projectId) });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function remove(userId: string, name: string) {
    if (
      !(await confirm({
        title: `Remove ${name}?`,
        description: "They lose access to this project.",
        confirmLabel: "Remove",
        destructive: true,
      }))
    )
      return;
    try {
      await api(`/projects/${projectId}/members/${userId}`, { method: "DELETE" });
      await queryClient.invalidateQueries({ queryKey: keys.members(projectId) });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  if (project.isError)
    return (
      <main className="p-4 sm:p-8">
        <LoadError error={project.error} onRetry={() => project.refetch()} />
      </main>
    );
  if (!project.data)
    return (
      <main className="p-4 sm:p-8">
        <TableSkeleton />
      </main>
    );
  const p = project.data;
  const controller = p.role === "controller";
  const active = p.status === "active";

  return (
    <>
      <TopBarTitle>
        {p.code} · {p.name}
      </TopBarTitle>
      <PageHeader
        title="Project settings"
        description={`${p.code} · ${p.name}`}
        back={{ to: `/projects/${projectId}`, label: "Drawing register" }}
      />
      <main className="flex-1 space-y-6 px-4 py-6 sm:px-8">
        {!active && (
          <p className="rounded-md border border-warning bg-warning/10 px-4 py-3 text-sm">
            This project is {p.status} and read-only.
            {user.isAdmin ? " Set it back to active to make changes." : ""}
          </p>
        )}

        {p.isMember && (
          <Card>
            <CardHeader>
              <CardTitle>My notifications</CardTitle>
            </CardHeader>
            <CardContent>
              <Switch
                checked={p.notify}
                disabled={!active}
                onChange={(notify) => putMember(user.id, { notify })}
                label="Email me about this project"
              />
            </CardContent>
          </Card>
        )}

        {(controller || user.isAdmin) && (
          <Card>
            <CardHeader>
              <CardTitle>Workflow and stamp</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <Switch
                checked={p.allowSelfApproval}
                disabled={!active}
                onChange={(allowSelfApproval) => save({ allowSelfApproval })}
                label="Allow an uploader to issue their own in-house revision"
              />
              <Field label="Stamp position" className="max-w-xs">
                <NativeSelect
                  value={p.stampPosition}
                  disabled={!active}
                  onChange={(e) => save({ stampPosition: e.target.value as StampPosition })}
                >
                  {Object.entries(STAMP_POSITIONS).map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </CardContent>
          </Card>
        )}

        {user.isAdmin && (
          <Card>
            <CardHeader>
              <CardTitle>Project (admin)</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-end">
              <Field label="Name" className="flex-1">
                <Input
                  defaultValue={p.name}
                  disabled={!active}
                  onBlur={(e) => e.target.value !== p.name && save({ name: e.target.value })}
                />
              </Field>
              <Field label="Status">
                <NativeSelect
                  value={p.status}
                  onChange={(e) => save({ status: e.target.value as Project["status"] })}
                >
                  <option value="active">Active</option>
                  <option value="completed">Completed</option>
                  <option value="archived">Archived</option>
                </NativeSelect>
              </Field>
            </CardContent>
            <CardContent className="space-y-2 pt-0">
              <p className="text-sm font-medium">Picture</p>
              <ImagePicker
                file={null}
                current={p.imageUrl}
                onChange={(file) => file && active && changeImage(file)}
                onError={(m) => toast.error(m)}
              />
              {p.imageUrl && active && (
                <Button variant="ghost" size="sm" onClick={removeImage}>
                  Remove picture
                </Button>
              )}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle>Members</CardTitle>
            {controller && active && (
              <Button size="sm" onClick={() => setAdding(true)}>
                <UserPlus /> Add member
              </Button>
            )}
          </CardHeader>
          <CardContent className="p-0">
            {members.isError ? (
              <LoadError error={members.error} onRetry={() => members.refetch()} />
            ) : (
              <ul className="divide-y divide-border">
                {members.data?.map((m) => {
                  const editable = controller && active && (m.userId !== user.id || user.isAdmin);
                  return (
                    <li key={m.userId} className="flex flex-wrap items-center gap-3 px-5 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">
                          {m.name}{" "}
                          {!m.isActive && (
                            <span className="text-xs font-normal text-muted-foreground">
                              (deactivated)
                            </span>
                          )}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {m.email}
                          {!m.notify && " · emails muted"}
                        </p>
                      </div>
                      {editable ? (
                        <>
                          <NativeSelect
                            className="w-48"
                            value={m.role}
                            onChange={(e) => putMember(m.userId, { role: e.target.value as Role })}
                          >
                            {ROLES.map((r) => (
                              <option key={r} value={r}>
                                {ROLE_LABELS[r]}
                              </option>
                            ))}
                          </NativeSelect>
                          <Button
                            variant="soft-destructive"
                            size="icon"
                            aria-label={`Remove ${m.name}`}
                            onClick={() => remove(m.userId, m.name)}
                          >
                            <Trash2 />
                          </Button>
                        </>
                      ) : (
                        <span className="text-sm text-muted-foreground">{ROLE_LABELS[m.role]}</span>
                      )}
                    </li>
                  );
                })}
                {members.data?.length === 0 && (
                  <li className="px-5 py-6 text-sm text-muted-foreground">
                    No members yet. Add the first one.
                  </li>
                )}
              </ul>
            )}
          </CardContent>
        </Card>
      </main>
      <AddMemberDialog projectId={projectId} open={adding} onClose={() => setAdding(false)} />
    </>
  );
}
