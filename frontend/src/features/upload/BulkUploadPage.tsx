import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowDownToLine, Play, RotateCw, Trash2, UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Field, NativeSelect } from "@/components/shared/Field";
import { PageHeader } from "@/components/shared/PageHeader";
import { LoadError, TableSkeleton } from "@/components/shared/PageSkeletons";
import { TopBarTitle } from "@/components/shared/TopBarTitle";
import type { RegisterRow } from "@/features/drawings/api";
import { useLookups, useParties, useProject } from "@/features/projects/api";
import { api, errorMessage, qs } from "@/lib/api";
import { pairFiles, parseDrawingName } from "@/lib/bulk";
import { fileProblem, LEVEL_RE, type Origin } from "@/lib/domain";
import { formatSize } from "@/lib/format";
import { runUploads, type RowProgress, type UploadRow } from "@/lib/upload";

const MAX_FILES = 100;
const MAX_ROWS = 50;

interface Row {
  ref: string;
  base: string;
  pdf?: File;
  dwg?: File;
  xref_zip?: File;
  problems: string[];
  origin: Origin;
  partyId: string;
  drawingNo: string;
  title: string;
  disciplineCode: string;
  typeCode: string;
  level: string;
  revCode: string;
  changeNote: string;
  progress?: RowProgress;
}

// An existing drawing with this number, null if none, undefined while looking
interface Match {
  drawingId: string;
  title: string;
  origin: Origin;
}

type Editable =
  | "origin"
  | "partyId"
  | "drawingNo"
  | "title"
  | "disciplineCode"
  | "typeCode"
  | "level"
  | "revCode"
  | "changeNote";

export function BulkUploadPage() {
  const { projectId = "" } = useParams();
  const queryClient = useQueryClient();
  const project = useProject(projectId);
  const lookups = useLookups();
  const parties = useParties();
  const [rows, setRows] = useState<Row[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [matches, setMatches] = useState<Record<string, Match | null>>({});
  const [suggested, setSuggested] = useState<Record<string, string>>({});
  const [batch, setBatch] = useState({
    origin: "consultant" as Origin,
    partyId: "",
    disciplineCode: "",
    typeCode: "",
    level: "",
    changeNote: "",
  });
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const counter = useRef(0);

  const patchRow = (ref: string, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.ref === ref ? { ...r, ...patch } : r)));

  function addFiles(list: FileList | File[]) {
    const files = [...list];
    if (files.length > MAX_FILES) return setNotice(`Drop at most ${MAX_FILES} files at once.`);
    const { groups, unsupported } = pairFiles(files);
    const room = MAX_ROWS - rows.length;
    const added: Row[] = groups.slice(0, room).map((g) => {
      const guess = parseDrawingName(g.base);
      return {
        ref: `row-${++counter.current}`,
        base: g.base,
        pdf: g.pdf,
        dwg: g.dwg,
        xref_zip: g.xref_zip,
        problems: g.problems,
        ...batch,
        drawingNo: guess.drawingNo,
        revCode: guess.revCode,
        title: "",
      };
    });
    setRows((rs) => [...rs, ...added]);
    const notes = [];
    if (unsupported.length)
      notes.push(`Skipped ${unsupported.length} file(s) that aren't PDF, DWG, DXF or ZIP.`);
    if (groups.length > room)
      notes.push(`Only ${MAX_ROWS} rows per batch: ${groups.length - room} left out.`);
    setNotice(notes.join(" ") || null);
  }

  // Look each number up in the project: a match makes the row a new revision of it
  const numbers = useMemo(
    () => [...new Set(rows.map((r) => r.drawingNo.trim().toUpperCase()).filter(Boolean))],
    [rows]
  );
  useEffect(() => {
    const missing = numbers.filter((n) => !(n in matches));
    if (!missing.length) return;
    const timer = setTimeout(async () => {
      const found: Record<string, Match | null> = {};
      await Promise.all(
        missing.map(async (n) => {
          try {
            const res = await api<{ items: RegisterRow[] }>(
              `/projects/${projectId}/drawings${qs({ q: n, view: "all", pageSize: 20 })}`
            );
            const hit = res.items.find((i) => i.drawingNo === n);
            found[n] = hit
              ? { drawingId: hit.drawingId, title: hit.title, origin: hit.origin }
              : null;
            if (hit && hit.origin === "in_house") {
              const next = await api<{ revCode: string | null }>(
                `/projects/${projectId}/next-rev?drawingId=${hit.drawingId}`
              );
              if (next.revCode) setSuggested((s) => ({ ...s, [n]: next.revCode! }));
            }
          } catch {
            found[n] = null;
          }
        })
      );
      setMatches((m) => ({ ...m, ...found }));
    }, 400);
    return () => clearTimeout(timer);
  }, [numbers, matches, projectId]);

  const matchOf = (r: Row) => matches[r.drawingNo.trim().toUpperCase()];

  // What is wrong with a row, or null. Blocks the start
  function rowProblem(r: Row): string | null {
    if (r.problems.length) return r.problems[0];
    if (!r.pdf) return "No PDF";
    for (const kind of ["pdf", "dwg", "xref_zip"] as const) {
      const f = r[kind];
      const problem = f && fileProblem(kind, f);
      if (problem) return problem;
    }
    if (r.changeNote.trim().length < 3) return "Change note missing";
    const match = matchOf(r);
    if (match === undefined && r.drawingNo.trim()) return "Checking number...";
    if (match)
      return match.origin === "consultant" && !r.revCode.trim() ? "Revision missing" : null;
    if (!r.title.trim() || !r.disciplineCode) return "Title and discipline needed";
    if (r.origin === "in_house" && (!r.typeCode || !LEVEL_RE.test(r.level)))
      return "Type and level needed";
    if (r.origin === "consultant" && (!r.partyId || !r.drawingNo.trim() || !r.revCode.trim()))
      return "Party, number and revision needed";
    return null;
  }

  // Two rows aimed at the same drawing
  const targetKey = (r: Row) => {
    const m = matchOf(r);
    if (m) return m.drawingId;
    return r.origin === "consultant" ? `new:${r.drawingNo.trim().toUpperCase()}` : null;
  };
  // A row whose draft was created but whose files failed is finished on its drawing page;
  // starting it again would hit "revision still open"
  const draftKept = (r: Row) => r.progress?.state === "failed" && Boolean(r.progress.drawingId);
  const pending = rows.filter((r) => r.progress?.state !== "done" && !draftKept(r));
  const duplicates = new Set(
    pending.map(targetKey).filter((k, i, all): k is string => Boolean(k) && all.indexOf(k) !== i)
  );
  const problemOf = (r: Row) =>
    rowProblem(r) ?? (duplicates.has(targetKey(r) ?? "") ? "Two rows for the same drawing" : null);
  const blocked = pending.some((r) => problemOf(r));

  function applyToAll() {
    setRows((rs) => rs.map((r) => (r.progress?.state === "done" ? r : { ...r, ...batch })));
  }

  function fillDown(field: Editable) {
    setRows((rs) => {
      const first = rs.find((r) => r.progress?.state !== "done");
      if (!first) return rs;
      return rs.map((r) => (r.progress?.state === "done" ? r : { ...r, [field]: first[field] }));
    });
  }

  async function start() {
    setRunning(true);
    setError(null);
    const todo: UploadRow[] = pending.map((r) => {
      const match = matchOf(r);
      return {
        clientRef: r.ref,
        target: match
          ? { kind: "existing", drawingId: match.drawingId }
          : r.origin === "in_house"
            ? {
                kind: "new",
                origin: "in_house",
                disciplineCode: r.disciplineCode,
                typeCode: r.typeCode,
                level: r.level,
                title: r.title,
              }
            : {
                kind: "new",
                origin: "consultant",
                partyId: r.partyId,
                drawingNo: r.drawingNo,
                disciplineCode: r.disciplineCode,
                title: r.title,
              },
        revCode:
          r.revCode.trim() || (match ? suggested[r.drawingNo.trim().toUpperCase()] : undefined),
        changeNote: r.changeNote,
        files: (["pdf", "dwg", "xref_zip"] as const)
          .filter((k) => r[k])
          .map((kind) => ({ kind, file: r[kind]! })),
      };
    });
    try {
      await runUploads(projectId, todo, (ref, progress) => patchRow(ref, { progress }));
    } catch (err) {
      setError(errorMessage(err));
      setRows((rs) =>
        rs.map((r) => (r.progress?.state === "hashing" ? { ...r, progress: undefined } : r))
      );
    } finally {
      setRunning(false);
      await queryClient.invalidateQueries({ queryKey: ["register", projectId] });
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
  const done = rows.filter((r) => r.progress?.state === "done");
  const failed = rows.filter((r) => r.progress?.state === "failed");
  const finished =
    !running &&
    rows.length > 0 &&
    rows.every((r) => r.progress?.state === "done" || r.progress?.state === "failed");

  const cell = "px-2 py-1.5 align-top";
  const input = "h-8 min-w-24 text-xs";
  const fillDownButton = (field: Editable) => (
    <button
      type="button"
      title="Copy the first row's value to every row"
      className="ml-1 text-muted-foreground hover:text-foreground"
      onClick={() => fillDown(field)}
    >
      <ArrowDownToLine className="inline h-3.5 w-3.5" />
    </button>
  );

  return (
    <>
      <TopBarTitle>
        {p.code} · {p.name}
      </TopBarTitle>
      <PageHeader
        title="Bulk upload"
        description="Drop up to 100 files. A PDF with a DWG or ZIP of the same name becomes one row."
        back={{ to: `/projects/${projectId}`, label: "Drawing register" }}
      />
      <main className="flex-1 space-y-6 px-4 py-6 sm:px-8">
        <label
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            addFiles(e.dataTransfer.files);
          }}
          className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed border-border px-4 text-center text-sm"
        >
          <UploadCloud className="h-6 w-6 text-muted-foreground" />
          <span className="font-semibold">
            Drop PDF, DWG, DXF and ZIP files here, or tap to choose
          </span>
          <span className="text-muted-foreground">
            {rows.length} of {MAX_ROWS} rows
          </span>
          <input
            type="file"
            multiple
            accept=".pdf,.dwg,.dxf,.zip"
            className="sr-only"
            onChange={(e) => e.target.files && addFiles(e.target.files)}
          />
        </label>
        {notice && <p className="text-sm text-muted-foreground">{notice}</p>}

        <Card>
          <CardHeader>
            <CardTitle>Batch fields</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Field label="Origin">
              <NativeSelect
                value={batch.origin}
                onChange={(e) => setBatch({ ...batch, origin: e.target.value as Origin })}
              >
                <option value="consultant">Consultant</option>
                <option value="in_house">In-house</option>
              </NativeSelect>
            </Field>
            {batch.origin === "consultant" ? (
              <Field label="Party">
                <NativeSelect
                  value={batch.partyId}
                  onChange={(e) => setBatch({ ...batch, partyId: e.target.value })}
                >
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
            ) : (
              <>
                <Field label="Type">
                  <NativeSelect
                    value={batch.typeCode}
                    onChange={(e) => setBatch({ ...batch, typeCode: e.target.value })}
                  >
                    <option value="">Choose...</option>
                    {lookups.data?.drawingTypes.map((x) => (
                      <option key={x.code} value={x.code}>
                        {x.code} · {x.name}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field label="Level">
                  <Input
                    value={batch.level}
                    maxLength={4}
                    onChange={(e) => setBatch({ ...batch, level: e.target.value.toUpperCase() })}
                  />
                </Field>
              </>
            )}
            <Field label="Discipline">
              <NativeSelect
                value={batch.disciplineCode}
                onChange={(e) => setBatch({ ...batch, disciplineCode: e.target.value })}
              >
                <option value="">Choose...</option>
                {lookups.data?.disciplines.map((x) => (
                  <option key={x.code} value={x.code}>
                    {x.code} · {x.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Change note" className="sm:col-span-2">
              <Input
                value={batch.changeNote}
                onChange={(e) => setBatch({ ...batch, changeNote: e.target.value })}
              />
            </Field>
            <div className="flex items-end">
              <Button
                type="button"
                variant="outline"
                disabled={!rows.length || running}
                onClick={applyToAll}
              >
                Apply to all
              </Button>
            </div>
          </CardContent>
        </Card>

        {rows.length > 0 && (
          <Card className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-sm">
              <thead className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className={cell}>Files</th>
                  <th className={cell}>Target</th>
                  <th className={cell}>Origin{fillDownButton("origin")}</th>
                  <th className={cell}>Number</th>
                  <th className={cell}>Title{fillDownButton("title")}</th>
                  <th className={cell}>Discipline{fillDownButton("disciplineCode")}</th>
                  <th className={cell}>Party / type, level</th>
                  <th className={cell}>Rev</th>
                  <th className={cell}>Change note{fillDownButton("changeNote")}</th>
                  <th className={cell}>State</th>
                  <th className={cell} />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r) => {
                  const match = matchOf(r);
                  const locked = running || r.progress?.state === "done" || draftKept(r);
                  const problem = r.progress?.state === "done" ? null : problemOf(r);
                  const set =
                    (field: Editable) =>
                    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
                      patchRow(r.ref, {
                        [field]:
                          field === "drawingNo" || field === "revCode" || field === "level"
                            ? e.target.value.toUpperCase()
                            : e.target.value,
                        progress: undefined,
                      });
                  return (
                    <tr key={r.ref} className={problem && !r.progress ? "bg-destructive/5" : ""}>
                      <td className={`${cell} max-w-48 text-xs`}>
                        {(["pdf", "dwg", "xref_zip"] as const).map((k) =>
                          r[k] ? (
                            <p key={k} className="truncate" title={r[k]!.name}>
                              {r[k]!.name}{" "}
                              <span className="text-muted-foreground">
                                {formatSize(r[k]!.size)}
                              </span>
                            </p>
                          ) : null
                        )}
                        {!r.pdf && <p className="font-semibold text-destructive">No PDF</p>}
                      </td>
                      <td className={cell}>
                        <span
                          className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${match ? "bg-accent text-accent-foreground" : "bg-secondary"}`}
                        >
                          {match === undefined && r.drawingNo
                            ? "Checking..."
                            : match
                              ? `New revision of ${r.drawingNo.trim().toUpperCase()}`
                              : "New drawing"}
                        </span>
                      </td>
                      <td className={cell}>
                        <NativeSelect
                          className={input}
                          value={r.origin}
                          disabled={locked || Boolean(match)}
                          onChange={set("origin")}
                        >
                          <option value="consultant">Consultant</option>
                          <option value="in_house">In-house</option>
                        </NativeSelect>
                      </td>
                      <td className={cell}>
                        <Input
                          className={`${input} font-mono`}
                          value={r.drawingNo}
                          disabled={locked}
                          onChange={set("drawingNo")}
                        />
                        {!match && r.origin === "in_house" && (
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            New in-house numbers are generated
                          </p>
                        )}
                      </td>
                      <td className={cell}>
                        <Input
                          className={input}
                          value={match ? match.title : r.title}
                          disabled={locked || Boolean(match)}
                          onChange={set("title")}
                        />
                      </td>
                      <td className={cell}>
                        <NativeSelect
                          className={input}
                          value={r.disciplineCode}
                          disabled={locked || Boolean(match)}
                          onChange={set("disciplineCode")}
                        >
                          <option value="">-</option>
                          {lookups.data?.disciplines.map((x) => (
                            <option key={x.code} value={x.code}>
                              {x.code}
                            </option>
                          ))}
                        </NativeSelect>
                      </td>
                      <td className={cell}>
                        {match ? (
                          <span className="text-xs text-muted-foreground">from the drawing</span>
                        ) : r.origin === "consultant" ? (
                          <NativeSelect
                            className={input}
                            value={r.partyId}
                            disabled={locked}
                            onChange={set("partyId")}
                          >
                            <option value="">Party...</option>
                            {parties.data
                              ?.filter((x) => x.isActive && x.type !== "subcontractor")
                              .map((x) => (
                                <option key={x.id} value={x.id}>
                                  {x.name}
                                </option>
                              ))}
                          </NativeSelect>
                        ) : (
                          <div className="flex gap-1">
                            <NativeSelect
                              className={input}
                              value={r.typeCode}
                              disabled={locked}
                              onChange={set("typeCode")}
                            >
                              <option value="">Type</option>
                              {lookups.data?.drawingTypes.map((x) => (
                                <option key={x.code} value={x.code}>
                                  {x.code}
                                </option>
                              ))}
                            </NativeSelect>
                            <Input
                              className={`${input} w-16 min-w-16`}
                              placeholder="Level"
                              maxLength={4}
                              value={r.level}
                              disabled={locked}
                              onChange={set("level")}
                            />
                          </div>
                        )}
                      </td>
                      <td className={cell}>
                        <Input
                          className={`${input} w-20 min-w-20 font-mono`}
                          value={r.revCode}
                          placeholder={
                            match
                              ? (suggested[r.drawingNo.trim().toUpperCase()] ?? "")
                              : r.origin === "in_house"
                                ? "R0"
                                : ""
                          }
                          disabled={locked}
                          onChange={set("revCode")}
                        />
                      </td>
                      <td className={cell}>
                        <Input
                          className={input}
                          value={r.changeNote}
                          disabled={locked}
                          onChange={set("changeNote")}
                        />
                      </td>
                      <td className={`${cell} w-44 text-xs`}>
                        {r.progress?.state === "uploading" ? (
                          <div className="h-2 overflow-hidden rounded-full bg-muted">
                            <div
                              className="h-full bg-primary"
                              style={{ width: `${r.progress.progress * 100}%` }}
                            />
                          </div>
                        ) : r.progress?.state === "hashing" ? (
                          "Checking..."
                        ) : r.progress?.state === "done" ? (
                          <Link
                            className="font-semibold text-success underline"
                            to={`/drawings/${r.progress.drawingId}`}
                          >
                            {r.progress.drawingNo} {r.progress.revCode}
                          </Link>
                        ) : r.progress?.state === "failed" ? (
                          <span className="text-destructive">
                            {r.progress.message}{" "}
                            {r.progress.drawingId && (
                              <Link className="underline" to={`/drawings/${r.progress.drawingId}`}>
                                Open draft
                              </Link>
                            )}
                          </span>
                        ) : problem ? (
                          <span className="text-destructive">{problem}</span>
                        ) : (
                          <span className="text-muted-foreground">Ready</span>
                        )}
                      </td>
                      <td className={cell}>
                        {!locked && (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Remove row"
                            onClick={() => setRows((rs) => rs.filter((x) => x.ref !== r.ref))}
                          >
                            <Trash2 />
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        )}

        {error && <p className="text-sm text-destructive">{error}</p>}

        {finished && (
          <Card>
            <CardContent className="space-y-2 p-5 text-sm">
              <p className="font-semibold">
                {done.length} uploaded, {failed.length} failed.
              </p>
              {failed.length > 0 && (
                <p className="text-muted-foreground">
                  Fix the failed rows and start again: only those are sent.
                </p>
              )}
              <Button asChild variant="outline">
                <Link to={`/projects/${projectId}?view=all&status=draft`}>
                  Open the new drafts in the register
                </Link>
              </Button>
            </CardContent>
          </Card>
        )}

        {pending.length > 0 && (
          <Button size="lg" disabled={blocked || running} onClick={start}>
            {failed.length ? <RotateCw /> : <Play />}
            {running
              ? "Uploading..."
              : failed.length
                ? `Retry ${pending.length} row${pending.length === 1 ? "" : "s"}`
                : `Start upload of ${pending.length} row${pending.length === 1 ? "" : "s"}`}
          </Button>
        )}
        {blocked && !running && (
          <p className="text-sm text-destructive">Fix the marked rows before starting.</p>
        )}
      </main>
    </>
  );
}
