import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/shared/Field";
import { Modal } from "@/components/shared/Modal";
import { PageHeader } from "@/components/shared/PageHeader";
import { EmptyState, LoadError, TableSkeleton } from "@/components/shared/PageSkeletons";
import { useSessionUser } from "@/features/auth/api";
import { api, errorMessage } from "@/lib/api";
import { ROLE_LABELS } from "@/lib/domain";
import { ImagePicker } from "@/components/shared/ImagePicker";
import { keys, uploadProjectImage, useProjects, type Project } from "./api";

function NewProjectDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [image, setImage] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const project = await api<Project>("/projects", { method: "POST", body: { code, name } });
      // The project exists either way; a failed picture can be added in settings
      if (image)
        await uploadProjectImage(project.id, image).catch((err) =>
          toast.error(`Picture not saved: ${errorMessage(err)}`)
        );
      await queryClient.invalidateQueries({ queryKey: keys.projects });
      toast.success(`Project ${project.code} created`);
      onClose();
      navigate(`/projects/${project.id}/settings`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="New project">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Project code" hint="Prefix of in-house drawing numbers, e.g. P2401.">
          <Input
            required
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            maxLength={12}
          />
        </Field>
        <Field label="Name">
          <Input required value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Picture (optional)">
          <ImagePicker file={image} onChange={setImage} onError={setError} />
        </Field>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "Creating..." : "Create project"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

const STATUS_STYLE = {
  active: "text-success",
  completed: "text-muted-foreground",
  archived: "text-muted-foreground",
};

export function ProjectsPage() {
  const user = useSessionUser();
  const projects = useProjects();
  const [creating, setCreating] = useState(false);

  return (
    <>
      <PageHeader
        title="Projects"
        description="Open a project to see its current drawing set."
        actions={
          user.isAdmin && (
            <Button onClick={() => setCreating(true)}>
              <Plus /> New project
            </Button>
          )
        }
      />
      <main className="flex-1 px-4 py-6 sm:px-8">
        {projects.isError ? (
          <LoadError error={projects.error} onRetry={() => projects.refetch()} />
        ) : !projects.data ? (
          <TableSkeleton rows={4} cols={3} />
        ) : !projects.data.length ? (
          <EmptyState title="No projects yet">
            {user.isAdmin
              ? "Create the first project with New project."
              : "Ask a document controller to add you to a project."}
          </EmptyState>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {projects.data.map((p) => (
              <Link key={p.id} to={`/projects/${p.id}`}>
                <Card className="h-full overflow-hidden transition-colors hover:border-primary/50">
                  <div className="flex aspect-[16/9] items-center justify-center bg-muted">
                    {p.imageUrl ? (
                      <img
                        src={p.imageUrl}
                        alt=""
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="font-display text-3xl font-extrabold tracking-tight text-muted-foreground/40">
                        {p.code}
                      </span>
                    )}
                  </div>
                  <CardContent className="space-y-2 p-5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-sm font-bold">{p.code}</span>
                      <span className={`text-xs font-semibold uppercase ${STATUS_STYLE[p.status]}`}>
                        {p.status}
                      </span>
                    </div>
                    <p className="font-display text-lg font-bold leading-tight">{p.name}</p>
                    <div className="flex justify-between text-sm text-muted-foreground">
                      <span>
                        {p.drawingCount} drawing{p.drawingCount === 1 ? "" : "s"}
                      </span>
                      {p.role && <span>{ROLE_LABELS[p.role]}</span>}
                    </div>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </main>
      <NewProjectDialog open={creating} onClose={() => setCreating(false)} />
    </>
  );
}
