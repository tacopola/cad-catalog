import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Download,
  ExternalLink,
  FilePlus2,
  Pencil,
  RotateCw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useConfirm } from "@/components/shared/ConfirmDialog";
import { Field, Textarea } from "@/components/shared/Field";
import { Modal } from "@/components/shared/Modal";
import { PageHeader } from "@/components/shared/PageHeader";
import { LoadError, TableSkeleton } from "@/components/shared/PageSkeletons";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { TopBarTitle } from "@/components/shared/TopBarTitle";
import { useSessionUser } from "@/features/auth/api";
import { api, errorMessage } from "@/lib/api";
import { atLeast, fileProblem, KIND_LABELS, ORIGIN_LABELS } from "@/lib/domain";
import { formatDate, formatDateTime, formatSize } from "@/lib/format";
import { putFile, sha256 } from "@/lib/upload";
import {
  downloadUrl,
  drawingKeys,
  transition,
  useDrawing,
  useDrawingEvents,
  type Action,
  type Drawing,
  type DrawingFile,
  type Revision,
} from "./api";

function Banner({ tone, children }: { tone: "warning" | "error"; children: React.ReactNode }) {
  return (
    <div
      className={`flex items-start gap-2 rounded-md border px-4 py-3 text-sm ${
        tone === "error"
          ? "border-destructive/40 bg-destructive/5 text-destructive"
          : "border-warning bg-warning/10"
      }`}
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <div>{children}</div>
    </div>
  );
}

// Viewers download the stamped copy (the API swaps it in); it may still be in progress
function FileButtons({ revision, viewer }: { revision: Revision; viewer: boolean }) {
  const files = revision.files.filter(
    (f) => f.status === "uploaded" && (viewer || f.kind !== "pdf_stamped")
  );
  const stamped = revision.files.find((f) => f.kind === "pdf_stamped" && f.status === "uploaded");
  const stampReady = revision.stampStatus === "done";
  return (
    <div className="flex flex-wrap gap-2">
      {files.map((f) =>
        viewer && f.kind === "pdf" && !stampReady ? (
          <span
            key={f.id}
            className="rounded-md border border-dashed border-border px-3 py-2 text-xs text-muted-foreground"
          >
            Stamped PDF in preparation
          </span>
        ) : (
          <Button key={f.id} asChild variant="outline" size="sm">
            <a href={downloadUrl(f.id)}>
              <Download /> {KIND_LABELS[f.kind]}{" "}
              <span className="text-muted-foreground">{formatSize(f.sizeBytes)}</span>
            </a>
          </Button>
        )
      )}
      {!viewer && stamped && stampReady && (
        <Button asChild variant="outline" size="sm">
          <a href={downloadUrl(stamped.id)}>
            <Download /> Stamped PDF
          </a>
        </Button>
      )}
    </div>
  );
}

function Preview({ revision, viewer }: { revision: Revision; viewer: boolean }) {
  const pdf = revision.files.find((f) => f.kind === "pdf" && f.status === "uploaded");
  const stamped = revision.files.find((f) => f.kind === "pdf_stamped" && f.status === "uploaded");
  const stampReady = revision.stampStatus === "done";
  if (!pdf || (viewer && !stampReady)) return null;
  const id = !viewer && stamped && stampReady ? stamped.id : pdf.id;
  return (
    <>
      {/* Embedded PDFs are unreliable on phones: open them in a new tab instead */}
      <Button asChild className="md:hidden">
        <a href={downloadUrl(id, true)} target="_blank" rel="noreferrer">
          <ExternalLink /> Open PDF
        </a>
      </Button>
      <iframe
        title="PDF preview"
        src={downloadUrl(id, true)}
        className="hidden h-[70vh] w-full rounded-md border border-border md:block"
      />
    </>
  );
}

// Replace or add one file on a draft: hash, presign, PUT, complete
function DraftFiles({ revision, onChange }: { revision: Revision; onChange: () => void }) {
  const confirm = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);

  async function upload(kind: "pdf" | "dwg" | "xref_zip", file: File) {
    const problem = fileProblem(kind, file);
    if (problem) return toast.error(problem);
    setBusy(kind);
    setProgress(0);
    try {
      const target = await api<{
        fileId: string;
        uploadUrl: string;
        headers: Record<string, string>;
      }>(`/revisions/${revision.id}/files`, {
        method: "POST",
        body: { kind, originalName: file.name, sizeBytes: file.size, sha256: await sha256(file) },
      });
      await putFile(target.uploadUrl, target.headers, file, setProgress);
      const done = await api<{ status: string; rejectReason?: string }>(
        `/files/${target.fileId}/complete`,
        { method: "POST" }
      );
      if (done.status === "uploaded") toast.success(`${file.name} uploaded`);
      else toast.error(done.rejectReason ?? "File rejected");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
      onChange();
    }
  }

  async function remove(f: DrawingFile) {
    if (
      !(await confirm({
        title: `Remove the ${KIND_LABELS[f.kind]}?`,
        confirmLabel: "Remove",
        destructive: true,
      }))
    )
      return;
    try {
      await api(`/revisions/${revision.id}/files/${f.id}`, { method: "DELETE" });
    } catch (err) {
      toast.error(errorMessage(err));
    }
    onChange();
  }

  return (
    <div className="space-y-2">
      {(["pdf", "dwg", "xref_zip"] as const).map((kind) => {
        const f = revision.files.find((x) => x.kind === kind);
        return (
          <div
            key={kind}
            className="flex flex-wrap items-center gap-2 rounded-md border border-border px-3 py-2 text-sm"
          >
            <span className="w-20 font-semibold">
              {KIND_LABELS[kind]}
              {kind === "pdf" && " *"}
            </span>
            <span className="min-w-0 flex-1 truncate text-muted-foreground">
              {busy === kind
                ? `Uploading ${Math.round(progress * 100)}%`
                : f
                  ? `${f.originalName ?? f.displayName} · ${f.status === "uploaded" ? formatSize(f.sizeBytes) : f.status === "pending" ? "upload not finished" : `rejected: ${f.rejectReason}`}`
                  : "none"}
            </span>
            <label className="cursor-pointer rounded-md border border-input px-3 py-1.5 text-xs font-medium hover:bg-accent">
              {f ? "Replace" : "Add"}
              <input
                type="file"
                className="sr-only"
                accept={kind === "pdf" ? ".pdf" : kind === "dwg" ? ".dwg,.dxf" : ".zip"}
                disabled={Boolean(busy)}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void upload(kind, file);
                }}
              />
            </label>
            {f && (
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove ${KIND_LABELS[kind]}`}
                onClick={() => remove(f)}
              >
                <Trash2 />
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}

type Dialog =
  { action: Action; revision: Revision } | { action: "edit"; revision: Revision } | null;

function ActionDialog({
  dialog,
  drawing,
  onClose,
  onDone,
}: {
  dialog: Dialog;
  drawing: Drawing;
  onClose: () => void;
  onDone: () => void;
}) {
  const [note, setNote] = useState(dialog?.action === "edit" ? dialog.revision.changeNote : "");
  const [busy, setBusy] = useState(false);
  if (!dialog) return null;
  const { revision } = dialog;
  const current = drawing.revisions.find((r) => r.id === drawing.currentRevisionId);

  async function run() {
    setBusy(true);
    try {
      if (dialog!.action === "edit") {
        await api(`/revisions/${revision.id}`, { method: "PATCH", body: { changeNote: note } });
        toast.success("Change note saved");
      } else {
        await transition(revision.id, dialog!.action, note || undefined);
        toast.success(
          {
            submit: "Sent for review",
            return: "Returned to the uploader",
            issue: "Issued for construction",
            void: "Withdrawn",
          }[dialog!.action]
        );
      }
      onDone();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const titles = {
    submit: `Send ${revision.revCode} for review?`,
    return: `Return ${revision.revCode}`,
    issue: `Issue ${revision.revCode} for construction?`,
    void: `Withdraw ${revision.revCode}`,
    edit: `Change note of ${revision.revCode}`,
  };
  const needsNote =
    dialog.action === "return" || dialog.action === "void" || dialog.action === "edit";

  return (
    <Modal open onClose={onClose} title={titles[dialog.action]}>
      <div className="space-y-4 text-sm">
        {dialog.action === "issue" && (
          <p>
            {current && current.id !== revision.id
              ? `${current.revCode} will be superseded. Site staff holding ${current.revCode} prints will see it is out of date when they scan the QR code.`
              : `${revision.revCode} becomes the current revision of ${drawing.drawingNo}.`}{" "}
            Everyone on the project is emailed.
          </p>
        )}
        {dialog.action === "submit" && (
          <p>
            Approvers and document controllers are asked to review it. The draft is locked while in
            review.
          </p>
        )}
        {dialog.action === "void" && (
          <p>
            A withdrawn revision should never have been used.{" "}
            {revision.status === "issued" &&
              "The drawing will have no current revision until a new one is issued."}
          </p>
        )}
        {needsNote && (
          <Field
            label={
              dialog.action === "return"
                ? "Comment for the uploader"
                : dialog.action === "void"
                  ? "Reason"
                  : "Change note"
            }
          >
            <Textarea autoFocus value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={dialog.action === "void" ? "destructive" : "default"}
            disabled={
              busy || (needsNote && note.trim().length < (dialog.action === "edit" ? 3 : 1))
            }
            onClick={run}
          >
            {
              {
                submit: "Send for review",
                return: "Return",
                issue: "Issue",
                void: "Withdraw",
                edit: "Save",
              }[dialog.action]
            }
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function Activity({ drawingId }: { drawingId: string }) {
  const events = useDrawingEvents(drawingId);
  if (events.isError) return <LoadError error={events.error} onRetry={() => events.refetch()} />;
  if (!events.data) return <TableSkeleton rows={4} cols={2} />;
  if (!events.data.length) return <p className="text-sm text-muted-foreground">No activity yet.</p>;
  return (
    <ol className="space-y-3">
      {events.data.map((e) => (
        <li
          key={e.id}
          className="flex flex-col gap-0.5 border-l-2 border-border pl-3 text-sm sm:flex-row sm:gap-3"
        >
          <span className="shrink-0 text-xs text-muted-foreground sm:w-36 sm:text-sm">
            {formatDateTime(e.createdAt)}
          </span>
          <span>{e.text}</span>
        </li>
      ))}
    </ol>
  );
}

export function DrawingPage() {
  const { drawingId = "" } = useParams();
  const user = useSessionUser();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const drawing = useDrawing(drawingId);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [tab, setTab] = useState<"history" | "activity">("history");

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: drawingKeys.drawing(drawingId) });
    void queryClient.invalidateQueries({ queryKey: drawingKeys.events(drawingId) });
    void queryClient.invalidateQueries({ queryKey: ["register"] });
    void queryClient.invalidateQueries({ queryKey: drawingKeys.reviews });
  };

  if (drawing.isError)
    return (
      <main className="p-4 sm:p-8">
        <LoadError error={drawing.error} onRetry={() => drawing.refetch()} />
      </main>
    );
  if (!drawing.data)
    return (
      <main className="p-4 sm:p-8">
        <TableSkeleton />
      </main>
    );
  const d = drawing.data;
  const role = d.project.role;
  const viewer = role === "viewer";
  const active = d.project.status === "active";
  const current = d.revisions.find((r) => r.id === d.currentRevisionId);
  const open = d.revisions.find((r) => r.status === "draft" || r.status === "in_review");
  const canEditOpen =
    open &&
    open.status === "draft" &&
    active &&
    (open.uploadedBy === user.id || role === "controller");
  const isApprover = atLeast(role, "approver");
  const selfBlocked = (r: Revision) =>
    d.origin === "in_house" && r.uploadedBy === user.id && !d.project.allowSelfApproval;

  async function discard(r: Revision) {
    if (
      !(await confirm({
        title: `Discard draft ${r.revCode}?`,
        description: "The draft and its files are deleted. This can't be undone.",
        confirmLabel: "Discard",
        destructive: true,
      }))
    )
      return;
    try {
      const res = await api<{ drawingDeleted: boolean }>(`/revisions/${r.id}`, {
        method: "DELETE",
      });
      toast.success("Draft discarded");
      if (res.drawingDeleted) navigate(`/projects/${d.projectId}`);
      else refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function restamp(r: Revision) {
    try {
      await api(`/revisions/${r.id}/restamp`, { method: "POST" });
      toast.success("Stamping queued");
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const rejected = d.revisions.flatMap((r) =>
    r.files.filter((f) => f.status === "rejected").map((f) => ({ r, f }))
  );
  const stampFailed = d.revisions.filter((r) => r.stampStatus === "failed");

  return (
    <>
      <TopBarTitle>
        {d.project.code} · {d.project.name}
      </TopBarTitle>
      <PageHeader
        back={{ to: `/projects/${d.projectId}`, label: "Drawing register" }}
        title={<span className="font-mono">{d.drawingNo}</span>}
        description={
          <>
            {d.title} · {d.disciplineCode} {d.disciplineName} · {ORIGIN_LABELS[d.origin]}
            {d.partyName && ` · ${d.partyName}`}
            {d.typeName && ` · ${d.typeName}`}
            {d.level && ` · Level ${d.level}`}
          </>
        }
        actions={
          <>
            {atLeast(role, "uploader") && active && !open && (
              <Button asChild>
                <Link to={`/projects/${d.projectId}/upload?drawing=${d.id}`}>
                  <FilePlus2 /> New revision
                </Link>
              </Button>
            )}
          </>
        }
      />

      <main className="flex-1 space-y-6 px-4 py-6 sm:px-8">
        {stampFailed.map((r) => (
          <Banner key={r.id} tone="error">
            Stamping the PDF of {r.revCode} failed. Viewers can't download it until stamping is
            retried.
            {role === "controller" && (
              <Button size="sm" variant="outline" className="ml-3" onClick={() => restamp(r)}>
                <RotateCw /> Retry stamping
              </Button>
            )}
          </Banner>
        ))}
        {!viewer &&
          rejected.map(({ r, f }) => (
            <Banner key={f.id} tone="error">
              The {KIND_LABELS[f.kind]} of {r.revCode} was rejected: {f.rejectReason}
            </Banner>
          ))}
        {!viewer && open && current && (
          <Banner tone="warning">
            A newer revision, {open.revCode}, is{" "}
            {open.status === "draft" ? "being prepared" : "in review"}.
          </Banner>
        )}

        {/* Current revision */}
        <Card>
          <CardHeader className="flex-row flex-wrap items-center gap-3 space-y-0">
            <CardTitle>Current revision</CardTitle>
            {current && <StatusBadge status={current.status} />}
          </CardHeader>
          <CardContent className="space-y-4">
            {current ? (
              <>
                <div className="grid gap-3 text-sm sm:grid-cols-3">
                  <div>
                    <p className="text-muted-foreground">Revision</p>
                    <p className="font-mono text-lg font-bold">{current.revCode}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Issued</p>
                    <p className="font-semibold">{formatDate(current.issuedAt)}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Change</p>
                    <p>{current.changeNote}</p>
                  </div>
                </div>
                <FileButtons revision={current} viewer={viewer} />
                <Preview revision={current} viewer={viewer} />
              </>
            ) : (
              <p className="rounded-md bg-destructive/5 px-4 py-3 font-semibold text-destructive">
                No revision of this drawing is issued for construction. Do not build from any copy
                of it.
              </p>
            )}
          </CardContent>
        </Card>

        {/* The open revision and what this user may do with it */}
        {open && !viewer && (
          <Card>
            <CardHeader className="flex-row flex-wrap items-center gap-3 space-y-0">
              <CardTitle>Revision {open.revCode}</CardTitle>
              <StatusBadge status={open.status} />
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <p>
                <span className="text-muted-foreground">Change note:</span> {open.changeNote}
              </p>
              {canEditOpen ? (
                <DraftFiles revision={open} onChange={refresh} />
              ) : (
                <FileButtons revision={open} viewer={false} />
              )}
              {active && (
                <div className="flex flex-wrap gap-2">
                  {open.status === "draft" && (
                    <Button onClick={() => setDialog({ action: "submit", revision: open })}>
                      Submit for review
                    </Button>
                  )}
                  {(open.status === "in_review" ||
                    (open.status === "draft" &&
                      d.origin === "consultant" &&
                      role === "controller")) &&
                    isApprover &&
                    !selfBlocked(open) && (
                      <Button
                        variant={open.status === "draft" ? "outline" : "default"}
                        onClick={() => setDialog({ action: "issue", revision: open })}
                      >
                        Issue{open.status === "draft" ? " directly" : ""}
                      </Button>
                    )}
                  {open.status === "in_review" && isApprover && (
                    <Button
                      variant="outline"
                      onClick={() => setDialog({ action: "return", revision: open })}
                    >
                      Return
                    </Button>
                  )}
                  {canEditOpen && (
                    <>
                      <Button
                        variant="outline"
                        onClick={() => setDialog({ action: "edit", revision: open })}
                      >
                        <Pencil /> Edit note
                      </Button>
                      <Button variant="soft-destructive" onClick={() => discard(open)}>
                        <Trash2 /> Discard draft
                      </Button>
                    </>
                  )}
                </div>
              )}
              {open.status === "in_review" && isApprover && selfBlocked(open) && (
                <p className="text-muted-foreground">
                  You uploaded this revision, so someone else must issue it.
                </p>
              )}
            </CardContent>
          </Card>
        )}

        {/* History and activity */}
        <Card>
          <CardHeader className="flex-row gap-4 space-y-0 border-b border-border pb-0">
            {(["history", "activity"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`-mb-px border-b-2 pb-3 text-sm font-semibold ${tab === t ? "border-primary" : "border-transparent text-muted-foreground"}`}
              >
                {t === "history" ? "Revision history" : "Activity"}
              </button>
            ))}
          </CardHeader>
          <CardContent className="pt-5">
            {tab === "activity" ? (
              <Activity drawingId={d.id} />
            ) : (
              <ul className="divide-y divide-border">
                {d.revisions.map((r) => (
                  <li key={r.id} className="space-y-2 py-4 first:pt-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-base font-bold">{r.revCode}</span>
                      <StatusBadge status={r.status} />
                      <span className="text-xs text-muted-foreground">
                        Uploaded by {r.uploaderName} on {formatDate(r.createdAt)}
                        {r.issuedAt &&
                          ` · issued ${formatDate(r.issuedAt)}${r.reviewerName ? ` by ${r.reviewerName}` : ""}`}
                      </span>
                      {user.isAdmin && r.status !== "void" && active && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="ml-auto text-destructive"
                          onClick={() => setDialog({ action: "void", revision: r })}
                        >
                          Withdraw
                        </Button>
                      )}
                    </div>
                    <p className="text-sm">{r.changeNote}</p>
                    {r.voidReason && (
                      <p className="text-sm text-muted-foreground">Withdrawn: {r.voidReason}</p>
                    )}
                    <FileButtons revision={r} viewer={viewer} />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </main>

      <ActionDialog
        key={dialog ? `${dialog.action}:${dialog.revision.id}` : "none"}
        dialog={dialog}
        drawing={d}
        onClose={() => setDialog(null)}
        onDone={refresh}
      />
    </>
  );
}
