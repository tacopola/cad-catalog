import { api } from "./api";

// SHA-256 in hex. Web Crypto runs it off the main thread, so the page stays responsive
export async function sha256(file: File): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// PUT straight to storage with the headers the API signed, reporting progress (0-1)
export function putFile(
  url: string,
  headers: Record<string, string>,
  file: File,
  onProgress: (p: number) => void
) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(`Upload failed (${xhr.status})`));
    xhr.onerror = () => reject(new Error("Upload failed: network error"));
    xhr.send(file);
  });
}

export type UploadTarget =
  | {
      kind: "new";
      origin: "in_house";
      disciplineCode: string;
      typeCode: string;
      level: string;
      title: string;
    }
  | {
      kind: "new";
      origin: "consultant";
      partyId: string;
      drawingNo: string;
      disciplineCode: string;
      title: string;
    }
  | { kind: "existing"; drawingId: string };

export interface UploadRow {
  clientRef: string;
  target: UploadTarget;
  revCode?: string;
  changeNote: string;
  files: { kind: "pdf" | "dwg" | "xref_zip"; file: File }[];
}

export type StartResult =
  | {
      clientRef: string;
      ok: true;
      drawingId: string;
      revisionId: string;
      drawingNo: string;
      revCode: string;
      files: { fileId: string; kind: string; uploadUrl: string; headers: Record<string, string> }[];
    }
  | { clientRef: string; ok: false; error: { code: string; message: string } };

export type RowProgress =
  | { state: "hashing" }
  | { state: "uploading"; progress: number; drawingId: string }
  | { state: "done"; drawingId: string; revisionId: string; drawingNo: string; revCode: string }
  | { state: "failed"; message: string; drawingId?: string };

// Runs a set of rows through start, upload (three files at a time) and complete.
// Rows succeed or fail on their own
export async function runUploads(
  projectId: string,
  rows: UploadRow[],
  onRow: (clientRef: string, p: RowProgress) => void
) {
  for (const r of rows) onRow(r.clientRef, { state: "hashing" });
  const hashed = [];
  for (const r of rows) {
    const files = [];
    for (const f of r.files)
      files.push({
        kind: f.kind,
        originalName: f.file.name,
        sizeBytes: f.file.size,
        sha256: await sha256(f.file),
      });
    hashed.push({
      clientRef: r.clientRef,
      target: r.target,
      revCode: r.revCode || undefined,
      changeNote: r.changeNote,
      files,
    });
  }

  const { items } = await api<{ items: StartResult[] }>(`/projects/${projectId}/uploads`, {
    method: "POST",
    body: { items: hashed },
  });

  const tasks: (() => Promise<void>)[] = [];
  const pending = new Map<
    string,
    { total: number; loaded: Map<string, number>; failed: boolean }
  >();
  for (const item of items) {
    if (!item.ok) {
      onRow(item.clientRef, { state: "failed", message: item.error.message });
      continue;
    }
    const row = rows.find((r) => r.clientRef === item.clientRef)!;
    const total = row.files.reduce((n, f) => n + f.file.size, 0);
    const track = { total, loaded: new Map<string, number>(), failed: false };
    pending.set(item.clientRef, track);
    onRow(item.clientRef, { state: "uploading", progress: 0, drawingId: item.drawingId });
    let left = item.files.length;
    for (const target of item.files) {
      const file = row.files.find((f) => f.kind === target.kind)!.file;
      tasks.push(async () => {
        if (track.failed) return;
        try {
          await putFile(target.uploadUrl, target.headers, file, (p) => {
            track.loaded.set(target.fileId, p * file.size);
            const loaded = [...track.loaded.values()].reduce((a, b) => a + b, 0);
            onRow(item.clientRef, {
              state: "uploading",
              progress: loaded / total,
              drawingId: item.drawingId,
            });
          });
          const done = await api<{ status: string; rejectReason?: string }>(
            `/files/${target.fileId}/complete`,
            { method: "POST" }
          );
          if (done.status !== "uploaded") throw new Error(done.rejectReason ?? "File rejected");
          if (--left === 0)
            onRow(item.clientRef, {
              state: "done",
              drawingId: item.drawingId,
              revisionId: item.revisionId,
              drawingNo: item.drawingNo,
              revCode: item.revCode,
            });
        } catch (err) {
          track.failed = true;
          onRow(item.clientRef, {
            state: "failed",
            message: `${item.drawingNo} ${item.revCode}: ${(err as Error).message}. The draft was kept; finish or discard it on the drawing page.`,
            drawingId: item.drawingId,
          });
        }
      });
    }
  }

  // Three uploads at a time
  let next = 0;
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      while (next < tasks.length) await tasks[next++]();
    })
  );
  return items;
}
