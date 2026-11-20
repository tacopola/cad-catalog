import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { UploadCloud, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Field, NativeSelect, Textarea } from "@/components/shared/Field";
import { PageHeader } from "@/components/shared/PageHeader";
import { LoadError, TableSkeleton } from "@/components/shared/PageSkeletons";
import { TopBarTitle } from "@/components/shared/TopBarTitle";
import { useDrawing, type RegisterRow } from "@/features/drawings/api";
import { useLookups, useParties, useProject } from "@/features/projects/api";
import { api, errorMessage, qs } from "@/lib/api";
import { fileProblem, KIND_LABELS, LEVEL_RE } from "@/lib/domain";
import { formatSize } from "@/lib/format";
import { runUploads, type RowProgress, type UploadTarget } from "@/lib/upload";

type Kind = "pdf" | "dwg" | "xref_zip";

function DropZone({
  kind,
  file,
  onFile,
  required,
}: {
  kind: Kind;
  file: File | null;
  onFile: (f: File | null) => void;
  required?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const accept = kind === "pdf" ? ".pdf" : kind === "dwg" ? ".dwg,.dxf" : ".zip";
  const pick = (f: File | undefined) => {
    if (!f) return;
    const problem = fileProblem(kind, f);
    setError(problem);
    if (!problem) onFile(f);
  };
  return (
    <div>
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          pick(e.dataTransfer.files[0]);
        }}
        className={`flex min-h-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed px-4 py-4 text-center text-sm ${
          over ? "border-primary bg-accent" : "border-border"
        }`}
      >
        <span className="font-semibold">
          {KIND_LABELS[kind]}{" "}
          {required ? (
            <span className="text-destructive">(required)</span>
          ) : (
            <span className="text-muted-foreground">(optional)</span>
          )}
        </span>
        {file ? (
          <span className="flex items-center gap-2 text-muted-foreground">
            {file.name} · {formatSize(file.size)}
            <button
              type="button"
              aria-label="Remove file"
              onClick={(e) => {
                e.preventDefault();
                onFile(null);
              }}
            >
              <X className="h-4 w-4" />
            </button>
          </span>
        ) : (
          <span className="text-muted-foreground">
            <UploadCloud className="mr-1 inline h-4 w-4" />
            Drop a file or tap to choose ({accept.replaceAll(",", ", ")})
          </span>
        )}
        <input
          type="file"
          accept={accept}
          className="sr-only"
          onChange={(e) => pick(e.target.files?.[0])}
        />
      </label>
      {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
    </div>
  );
}

function DrawingPicker({
  projectId,
  onPick,
}: {
  projectId: string;
  onPick: (r: RegisterRow) => void;
}) {
  const [q, setQ] = useState("");
  const results = useQuery({
    queryKey: ["drawing-pick", projectId, q],
    queryFn: () =>
      api<{ items: RegisterRow[] }>(
        `/projects/${projectId}/drawings${qs({ q, view: "all", pageSize: 10 })}`
      ),
    enabled: q.trim().length > 0,
  });
  return (
    <div className="space-y-2">
      <Input
        placeholder="Search drawing number or title"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {results.data && (
        <ul className="divide-y divide-border rounded-md border border-border">
          {results.data.items.map((r) => (
            <li key={r.drawingId}>
              <button
                type="button"
                className="w-full px-3 py-2 text-left text-sm hover:bg-accent"
                onClick={() => onPick(r)}
              >
                <span className="font-mono font-semibold">{r.drawingNo}</span> · {r.title}
              </button>
            </li>
          ))}
          {!results.data.items.length && (
            <li className="px-3 py-2 text-sm text-muted-foreground">No drawings found.</li>
          )}
        </ul>
      )}
    </div>
  );
}

export function UploadPage() {
  const { projectId = "" } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const project = useProject(projectId);
  const lookups = useLookups();
  const parties = useParties();

  const [mode, setMode] = useState<"new" | "existing">(params.get("drawing") ? "existing" : "new");
  const [existingId, setExistingId] = useState(params.get("drawing") ?? "");
  const existing = useDrawing(existingId);
  const [origin, setOrigin] = useState<"in_house" | "consultant">("in_house");
  const [disciplineCode, setDiscipline] = useState("");
  const [typeCode, setType] = useState("");
  const [level, setLevel] = useState("");
  const [title, setTitle] = useState("");
  const [partyId, setParty] = useState("");
  const [drawingNo, setDrawingNo] = useState("");
  // null: use the suggestion
  const [revOverride, setRevOverride] = useState<string | null>(null);
  const [changeNote, setChangeNote] = useState("");
  const [files, setFiles] = useState<Record<Kind, File | null>>({
    pdf: null,
    dwg: null,
    xref_zip: null,
  });
  const [progress, setProgress] = useState<RowProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const existingDrawing = existingId ? existing.data : undefined;
  const inHouse = mode === "new" ? origin === "in_house" : existingDrawing?.origin === "in_house";

  // In-house revision codes are suggested; consultant ones come off the title block
  const nextRev = useQuery({
    queryKey: ["next-rev", existingId],
    queryFn: () =>
      api<{ revCode: string | null }>(`/projects/${projectId}/next-rev?drawingId=${existingId}`),
    enabled: mode === "existing" && Boolean(existingId),
  });
  const suggestion =
    mode === "new" ? (origin === "in_house" ? "R0" : "") : (nextRev.data?.revCode ?? "");
  const revCode = revOverride ?? suggestion;
  const setRevCode = (v: string) => setRevOverride(v);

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
  const preview = `${p.code}-${disciplineCode || "??"}-${typeCode || "??"}-${level || "??"}-####`;
  const busy = progress?.state === "hashing" || progress?.state === "uploading";

  function problems(): string | null {
    if (!files.pdf) return "A PDF is required.";
    if (changeNote.trim().length < 3) return "Write a change note (at least 3 characters).";
    if (mode === "existing")
      return existingId
        ? !inHouse && !revCode.trim()
          ? "Enter the revision code."
          : null
        : "Choose the drawing.";
    if (!disciplineCode || !title.trim()) return "Fill in the discipline and title.";
    if (origin === "in_house" && (!typeCode || !LEVEL_RE.test(level)))
      return "Fill in the type and a level of 1 to 4 letters or digits.";
    if (origin === "consultant" && (!partyId || !drawingNo.trim() || !revCode.trim()))
      return "Fill in the party, the drawing number and the revision.";
    return null;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const problem = problems();
    if (problem) return setError(problem);
    setError(null);
    const target: UploadTarget =
      mode === "existing"
        ? { kind: "existing", drawingId: existingId }
        : origin === "in_house"
          ? { kind: "new", origin, disciplineCode, typeCode, level, title }
          : { kind: "new", origin, partyId, drawingNo, disciplineCode, title };
    try {
      let last: RowProgress | null = null;
      await runUploads(
        projectId,
        [
          {
            clientRef: "single",
            target,
            revCode: revCode.trim() || undefined,
            changeNote,
            files: (Object.entries(files) as [Kind, File | null][])
              .filter(([, f]) => f)
              .map(([kind, file]) => ({ kind, file: file! })),
          },
        ],
        (_, pr) => {
          last = pr;
          setProgress(pr);
        }
      );
      await queryClient.invalidateQueries({ queryKey: ["register", projectId] });
      const result = last as RowProgress | null;
      if (result?.state === "done") navigate(`/drawings/${result.drawingId}`);
      else if (result?.state === "failed") setError(result.message);
    } catch (err) {
      setProgress(null);
      setError(errorMessage(err));
    }
  }

  return (
    <>
      <TopBarTitle>
        {p.code} · {p.name}
      </TopBarTitle>
      <PageHeader
        title="Upload"
        description="A new drawing, or a new revision of one already in the register."
        back={{ to: `/projects/${projectId}`, label: "Drawing register" }}
      />
      <main className="flex-1 px-4 py-6 sm:px-8">
        <form onSubmit={submit} className="max-w-3xl space-y-6">
          <Card>
            <CardContent className="space-y-4 p-5">
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant={mode === "new" ? "default" : "outline"}
                  onClick={() => {
                    setMode("new");
                    setRevOverride(null);
                  }}
                >
                  New drawing
                </Button>
                <Button
                  type="button"
                  variant={mode === "existing" ? "default" : "outline"}
                  onClick={() => {
                    setMode("existing");
                    setRevOverride(null);
                  }}
                >
                  New revision
                </Button>
              </div>

              {mode === "existing" ? (
                existingDrawing ? (
                  <div className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm">
                    <span>
                      <span className="font-mono font-semibold">{existingDrawing.drawingNo}</span> ·{" "}
                      {existingDrawing.title}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setExistingId("")}
                    >
                      Change
                    </Button>
                  </div>
                ) : (
                  <DrawingPicker
                    projectId={projectId}
                    onPick={(r) => {
                      setExistingId(r.drawingId);
                      setRevOverride(null);
                    }}
                  />
                )
              ) : (
                <>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant={origin === "in_house" ? "secondary" : "ghost"}
                      onClick={() => {
                        setOrigin("in_house");
                        setRevOverride(null);
                      }}
                    >
                      In-house
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={origin === "consultant" ? "secondary" : "ghost"}
                      onClick={() => {
                        setOrigin("consultant");
                        setRevOverride(null);
                      }}
                    >
                      From a consultant
                    </Button>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {origin === "consultant" && (
                      <>
                        <Field label="Party">
                          <NativeSelect value={partyId} onChange={(e) => setParty(e.target.value)}>
                            <option value="">Choose...</option>
                            {parties.data
                              ?.filter((x) => x.isActive && x.type !== "subcontractor")
                              .map((x) => (
                                <option key={x.id} value={x.id}>
                                  {x.name}
                                </option>
                              ))}
                          </NativeSelect>
                        </Field>
                        <Field label="Drawing number" hint="Exactly as printed on the title block.">
                          <Input
                            value={drawingNo}
                            onChange={(e) => setDrawingNo(e.target.value.toUpperCase())}
                            maxLength={60}
                          />
                        </Field>
                      </>
                    )}
                    <Field label="Discipline">
                      <NativeSelect
                        value={disciplineCode}
                        onChange={(e) => setDiscipline(e.target.value)}
                      >
                        <option value="">Choose...</option>
                        {lookups.data?.disciplines.map((x) => (
                          <option key={x.code} value={x.code}>
                            {x.code} · {x.name}
                          </option>
                        ))}
                      </NativeSelect>
                    </Field>
                    {origin === "in_house" && (
                      <>
                        <Field label="Type">
                          <NativeSelect value={typeCode} onChange={(e) => setType(e.target.value)}>
                            <option value="">Choose...</option>
                            {lookups.data?.drawingTypes.map((x) => (
                              <option key={x.code} value={x.code}>
                                {x.code} · {x.name}
                              </option>
                            ))}
                          </NativeSelect>
                        </Field>
                        <Field label="Level" hint="e.g. L03, B1, RF, ZZ for several levels">
                          <Input
                            value={level}
                            maxLength={4}
                            onChange={(e) => setLevel(e.target.value.toUpperCase())}
                          />
                        </Field>
                      </>
                    )}
                    <Field label="Title" className="sm:col-span-2">
                      <Input value={title} onChange={(e) => setTitle(e.target.value)} />
                    </Field>
                  </div>
                  {origin === "in_house" && (
                    <p className="text-sm">
                      Drawing number: <span className="font-mono font-semibold">{preview}</span>{" "}
                      <span className="text-muted-foreground">
                        (the number is given when you upload)
                      </span>
                    </p>
                  )}
                </>
              )}

              <div className="grid gap-4 sm:grid-cols-3">
                <Field
                  label="Revision"
                  hint={
                    inHouse ? "Suggested; you can change it." : "As printed on the title block."
                  }
                >
                  <Input
                    value={revCode}
                    maxLength={10}
                    onChange={(e) => setRevCode(e.target.value.toUpperCase())}
                  />
                </Field>
                <Field label="Change note" className="sm:col-span-2">
                  <Textarea
                    value={changeNote}
                    maxLength={500}
                    onChange={(e) => setChangeNote(e.target.value)}
                    placeholder="What changed in this revision"
                  />
                </Field>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-3 sm:grid-cols-3">
            {(["pdf", "dwg", "xref_zip"] as const).map((kind) => (
              <DropZone
                key={kind}
                kind={kind}
                required={kind === "pdf"}
                file={files[kind]}
                onFile={(f) => setFiles((s) => ({ ...s, [kind]: f }))}
              />
            ))}
          </div>

          {progress && (
            <div className="space-y-1 text-sm">
              <p>
                {progress.state === "hashing"
                  ? "Checking files..."
                  : progress.state === "uploading"
                    ? `Uploading ${Math.round(progress.progress * 100)}%`
                    : progress.state === "done"
                      ? "Done"
                      : "Failed"}
              </p>
              {progress.state === "uploading" && (
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-primary transition-all"
                    style={{ width: `${progress.progress * 100}%` }}
                  />
                </div>
              )}
            </div>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
          {progress?.state === "failed" && progress.drawingId && (
            <Button asChild variant="outline">
              <Link to={`/drawings/${progress.drawingId}`}>Open the draft</Link>
            </Button>
          )}

          <Button type="submit" size="lg" disabled={busy}>
            {busy ? "Uploading..." : "Upload"}
          </Button>
        </form>
      </main>
    </>
  );
}
