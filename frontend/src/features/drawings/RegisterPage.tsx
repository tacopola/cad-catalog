import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Files, Search, Settings, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, Switch } from "@/components/shared/Field";
import { Modal } from "@/components/shared/Modal";
import { PageHeader } from "@/components/shared/PageHeader";
import { EmptyState, LoadError, TableSkeleton } from "@/components/shared/PageSkeletons";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { TopBarTitle } from "@/components/shared/TopBarTitle";
import { useLookups, useProject } from "@/features/projects/api";
import { errorMessage } from "@/lib/api";
import { atLeast, ORIGIN_LABELS, STATUS_LABELS, type RevisionStatus } from "@/lib/domain";
import { formatDate } from "@/lib/format";
import {
  transitionBatch,
  useRegister,
  type Action,
  type BatchResult,
  type RegisterQuery,
  type RegisterRow,
} from "./api";

const PAGE_SIZE = 50;

function useRegisterQuery(): [
  RegisterQuery,
  (patch: Partial<Record<keyof RegisterQuery, string | undefined>>) => void,
] {
  const [params, setParams] = useSearchParams();
  const query: RegisterQuery = {
    q: params.get("q") ?? undefined,
    discipline: params.get("discipline") ?? undefined,
    status: params.get("status") ?? undefined,
    origin: params.get("origin") ?? undefined,
    view: params.get("view") === "all" ? "all" : "current",
    sort: params.get("sort") ?? undefined,
    page: Number(params.get("page") ?? 1),
    pageSize: PAGE_SIZE,
  };
  // Filters live in the URL, so a filtered register can be bookmarked or shared
  const update = (patch: Partial<Record<keyof RegisterQuery, string | undefined>>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (v) next.set(k, v);
          else next.delete(k);
        }
        if (!("page" in patch)) next.delete("page");
        return next;
      },
      { replace: true }
    );
  return [query, update];
}

function SortHeader({
  label,
  field,
  sort,
  onSort,
}: {
  label: string;
  field: string;
  sort?: string;
  onSort: (s: string) => void;
}) {
  const active = sort === field || sort === `-${field}` || (!sort && field === "drawingNo");
  const desc = sort === `-${field}`;
  return (
    <button
      className="font-semibold hover:text-foreground"
      onClick={() => onSort(active && !desc ? `-${field}` : field)}
    >
      {label} {active ? (desc ? "↓" : "↑") : ""}
    </button>
  );
}

export function RegisterPage() {
  const { projectId = "" } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const project = useProject(projectId);
  const lookups = useLookups();
  const [query, update] = useRegisterQuery();
  const register = useRegister(projectId, query);
  const [search, setSearch] = useState(query.q ?? "");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [batch, setBatch] = useState<{ action: Action; results: BatchResult[] } | null>(null);
  const [running, setRunning] = useState(false);

  if (project.isError)
    return (
      <main className="p-4 sm:p-8">
        <LoadError error={project.error} onRetry={() => project.refetch()} />
      </main>
    );
  const role = project.data?.role;
  const staff = atLeast(role, "uploader");
  const active = project.data?.status === "active";
  const rows = register.data?.items ?? [];
  const total = register.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  async function runBatch(action: Action) {
    setRunning(true);
    try {
      const { results } = await transitionBatch([...selected], action);
      setBatch({ action, results });
      setSelected(new Set());
      await queryClient.invalidateQueries({ queryKey: ["register", projectId] });
      await queryClient.invalidateQueries({ queryKey: ["reviews"] });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRunning(false);
    }
  }

  const open = (r: RegisterRow) => navigate(`/drawings/${r.drawingId}`);
  const selectable = (r: RegisterRow) =>
    staff && active && (r.status === "draft" || r.status === "in_review");

  return (
    <>
      {project.data && (
        <TopBarTitle>
          {project.data.code} · {project.data.name}
        </TopBarTitle>
      )}
      <PageHeader
        back={{ to: "/projects", label: "Projects" }}
        title={project.data ? `${project.data.code} · ${project.data.name}` : "Drawing register"}
        description={
          project.data &&
          `Drawing register${project.data.status !== "active" ? ` · ${project.data.status}, read-only` : ""}`
        }
        actions={
          <>
            {staff && active && (
              <>
                <Button asChild>
                  <Link to={`/projects/${projectId}/upload`}>
                    <Upload /> Upload
                  </Link>
                </Button>
                <Button asChild variant="outline">
                  <Link to={`/projects/${projectId}/bulk-upload`}>
                    <Files /> Bulk upload
                  </Link>
                </Button>
              </>
            )}
            <Button asChild variant="outline" size="icon" aria-label="Project settings">
              <Link to={`/projects/${projectId}/settings`}>
                <Settings />
              </Link>
            </Button>
          </>
        }
      />

      <main className="flex-1 space-y-4 px-4 py-6 sm:px-8">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <form
            className="relative flex-1"
            onSubmit={(e) => {
              e.preventDefault();
              update({ q: search.trim() || undefined });
            }}
          >
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-10 pl-9"
              placeholder="Search number or title"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onBlur={() =>
                search.trim() !== (query.q ?? "") && update({ q: search.trim() || undefined })
              }
            />
          </form>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <NativeSelect
              value={query.discipline ?? ""}
              onChange={(e) => update({ discipline: e.target.value || undefined })}
              aria-label="Discipline"
            >
              <option value="">All disciplines</option>
              {lookups.data?.disciplines.map((d) => (
                <option key={d.code} value={d.code}>
                  {d.code} · {d.name}
                </option>
              ))}
            </NativeSelect>
            <NativeSelect
              value={query.origin ?? ""}
              onChange={(e) => update({ origin: e.target.value || undefined })}
              aria-label="Origin"
            >
              <option value="">All origins</option>
              <option value="in_house">In-house</option>
              <option value="consultant">Consultant</option>
            </NativeSelect>
            {staff && (
              <NativeSelect
                value={query.status ?? ""}
                onChange={(e) => update({ status: e.target.value || undefined })}
                aria-label="Status"
              >
                <option value="">All statuses</option>
                {(Object.keys(STATUS_LABELS) as RevisionStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABELS[s]}
                  </option>
                ))}
              </NativeSelect>
            )}
          </div>
          {/* Viewers always see the current set, so they get no toggle */}
          {staff && (
            <Switch
              checked={query.view !== "all"}
              onChange={(current) => update({ view: current ? undefined : "all" })}
              label="Current set"
            />
          )}
        </div>

        {staff && selected.size > 0 && (
          <div className="sticky top-16 z-10 flex flex-wrap items-center gap-2 rounded-md border border-primary/30 bg-accent px-4 py-2">
            <span className="text-sm font-semibold">{selected.size} selected</span>
            <Button size="sm" disabled={running} onClick={() => runBatch("submit")}>
              Submit for review
            </Button>
            {atLeast(role, "approver") && (
              <Button
                size="sm"
                variant="outline"
                disabled={running}
                onClick={() => runBatch("issue")}
              >
                Issue
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
          </div>
        )}

        {register.isError ? (
          <LoadError error={register.error} onRetry={() => register.refetch()} />
        ) : !register.data ? (
          <TableSkeleton rows={8} cols={6} />
        ) : !rows.length ? (
          <EmptyState
            title={
              query.q || query.discipline || query.status || query.origin
                ? "No drawings match"
                : "No drawings yet"
            }
          >
            {query.q || query.discipline || query.status || query.origin
              ? "Clear a filter or search for something else."
              : query.view !== "all" && staff
                ? "Nothing is issued yet. Turn off Current set to see drafts, or upload a drawing."
                : staff
                  ? "Upload the first drawing."
                  : "Nothing has been issued for construction on this project yet."}
          </EmptyState>
        ) : (
          <>
            {/* Desktop: table */}
            <Card className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    {staff && <th className="w-10 px-3 py-3" />}
                    <th className="px-3 py-3">
                      <SortHeader
                        label="Number"
                        field="drawingNo"
                        sort={query.sort}
                        onSort={(sort) => update({ sort })}
                      />
                    </th>
                    <th className="px-3 py-3">
                      <SortHeader
                        label="Title"
                        field="title"
                        sort={query.sort}
                        onSort={(sort) => update({ sort })}
                      />
                    </th>
                    <th className="px-3 py-3">
                      <SortHeader
                        label="Disc."
                        field="discipline"
                        sort={query.sort}
                        onSort={(sort) => update({ sort })}
                      />
                    </th>
                    <th className="px-3 py-3">Rev</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-3 py-3">
                      <SortHeader
                        label="Issued"
                        field="issuedAt"
                        sort={query.sort}
                        onSort={(sort) => update({ sort })}
                      />
                    </th>
                    <th className="px-3 py-3">Origin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((r) => (
                    <tr
                      key={r.drawingId}
                      className="cursor-pointer hover:bg-accent/50"
                      onClick={() => open(r)}
                    >
                      {staff && (
                        <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                          {selectable(r) && (
                            <input
                              type="checkbox"
                              className="h-4 w-4"
                              aria-label={`Select ${r.drawingNo}`}
                              checked={selected.has(r.revisionId)}
                              onChange={() => toggle(r.revisionId)}
                            />
                          )}
                        </td>
                      )}
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono font-semibold">
                        {r.drawingNo}
                      </td>
                      <td className="px-3 py-2.5">{r.title}</td>
                      <td className="px-3 py-2.5">{r.disciplineCode}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono">
                        {r.revCode}
                        {r.currentRevCode && r.currentRevCode !== r.revCode && (
                          <span className="ml-1 text-xs text-muted-foreground">
                            (current {r.currentRevCode})
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusBadge status={r.status} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">{formatDate(r.issuedAt)}</td>
                      <td className="px-3 py-2.5 text-muted-foreground">
                        {ORIGIN_LABELS[r.origin]}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>

            {/* Phone: cards */}
            <ul className="space-y-2 md:hidden">
              {rows.map((r) => (
                <li key={r.drawingId}>
                  <Card className="flex items-start gap-3 p-4" onClick={() => open(r)}>
                    {selectable(r) && (
                      <input
                        type="checkbox"
                        className="mt-1 h-5 w-5"
                        aria-label={`Select ${r.drawingNo}`}
                        checked={selected.has(r.revisionId)}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggle(r.revisionId)}
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="break-all font-mono text-sm font-semibold">
                        {r.drawingNo} · {r.revCode}
                      </p>
                      <p className="text-sm text-muted-foreground">{r.title}</p>
                    </div>
                    <StatusBadge status={r.status} />
                  </Card>
                </li>
              ))}
            </ul>

            <div className="flex items-center justify-between text-sm text-muted-foreground">
              <span>
                {total} drawing{total === 1 ? "" : "s"}
              </span>
              {pages > 1 && (
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="icon"
                    disabled={(query.page ?? 1) <= 1}
                    onClick={() => update({ page: String((query.page ?? 1) - 1) })}
                    aria-label="Previous page"
                  >
                    <ChevronLeft />
                  </Button>
                  <span>
                    Page {query.page} of {pages}
                  </span>
                  <Button
                    variant="outline"
                    size="icon"
                    disabled={(query.page ?? 1) >= pages}
                    onClick={() => update({ page: String((query.page ?? 1) + 1) })}
                    aria-label="Next page"
                  >
                    <ChevronRight />
                  </Button>
                </div>
              )}
            </div>
          </>
        )}
      </main>

      <Modal
        open={Boolean(batch)}
        onClose={() => setBatch(null)}
        title={batch?.action === "issue" ? "Issue results" : "Submit results"}
      >
        {batch && (
          <div className="space-y-3 text-sm">
            <p>
              {batch.results.filter((r) => r.ok).length} of {batch.results.length} done.
            </p>
            {batch.results.some((r) => !r.ok) && (
              <ul className="space-y-2">
                {batch.results
                  .filter((r) => !r.ok)
                  .map((r) => {
                    const row = rows.find((x) => x.revisionId === r.revisionId);
                    return (
                      <li
                        key={r.revisionId}
                        className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2"
                      >
                        <p className="font-mono font-semibold">
                          {row ? `${row.drawingNo} ${row.revCode}` : r.revisionId}
                        </p>
                        <p className="text-destructive">{r.error?.message}</p>
                      </li>
                    );
                  })}
              </ul>
            )}
            <div className="flex justify-end">
              <Button onClick={() => setBatch(null)}>Close</Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
