import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Field, NativeSelect, Switch } from "@/components/shared/Field";
import { Modal } from "@/components/shared/Modal";
import { PageHeader } from "@/components/shared/PageHeader";
import { EmptyState, LoadError, TableSkeleton } from "@/components/shared/PageSkeletons";
import { keys, useParties, type Party } from "@/features/projects/api";
import { api, errorMessage } from "@/lib/api";

const TYPES = {
  consultant: "Consultant",
  subcontractor: "Subcontractor",
  client: "Client",
} as const;

function PartyDialog({ party, onClose }: { party: Party | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(party?.name ?? "");
  const [type, setType] = useState<Party["type"]>(party?.type ?? "consultant");
  const [email, setEmail] = useState(party?.email ?? "");
  const [isActive, setIsActive] = useState(party?.isActive ?? true);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api(party ? `/parties/${party.id}` : "/parties", {
        method: party ? "PATCH" : "POST",
        body: { name, type, email, ...(party ? { isActive } : {}) },
      });
      await queryClient.invalidateQueries({ queryKey: keys.parties });
      toast.success("Saved");
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Modal open onClose={onClose} title={party ? `Edit ${party.name}` : "New party"}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Name">
          <Input required value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Type">
          <NativeSelect value={type} onChange={(e) => setType(e.target.value as Party["type"])}>
            {Object.entries(TYPES).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Email (optional)">
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        {party && <Switch checked={isActive} onChange={setIsActive} label="Active" />}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Save</Button>
        </div>
      </form>
    </Modal>
  );
}

export function PartiesPage() {
  const parties = useParties();
  const [editing, setEditing] = useState<Party | "new" | null>(null);
  return (
    <>
      <PageHeader
        title="Parties"
        description="Consultants, subcontractors and clients drawings come from or go to."
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus /> New party
          </Button>
        }
      />
      <main className="flex-1 px-4 py-6 sm:px-8">
        {parties.isError ? (
          <LoadError error={parties.error} onRetry={() => parties.refetch()} />
        ) : !parties.data ? (
          <TableSkeleton rows={5} cols={3} />
        ) : !parties.data.length ? (
          <EmptyState title="No parties yet">
            Add the architect, engineers and clients whose drawings you register.
          </EmptyState>
        ) : (
          <Card className="divide-y divide-border">
            {parties.data.map((p) => (
              <button
                key={p.id}
                className="flex w-full items-center gap-2 px-4 py-3 text-left hover:bg-accent/50"
                onClick={() => setEditing(p)}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{p.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {TYPES[p.type]}
                    {p.email && ` · ${p.email}`}
                  </p>
                </div>
                {!p.isActive && (
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                    Inactive
                  </span>
                )}
              </button>
            ))}
          </Card>
        )}
      </main>
      {editing && (
        <PartyDialog
          key={editing === "new" ? "new" : editing.id}
          party={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
