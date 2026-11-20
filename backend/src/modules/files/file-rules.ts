import { env } from "../../config/env";
import type { FileKind } from "../../db/schema";

export type UploadKind = Exclude<FileKind, "pdf_stamped">;

const MB = 1024 * 1024;

export const EXTENSIONS: Record<UploadKind, string[]> = {
  pdf: [".pdf"],
  dwg: [".dwg", ".dxf"],
  xref_zip: [".zip"],
};

export const maxBytes = (kind: UploadKind) =>
  (kind === "pdf" ? env.MAX_PDF_MB : env.MAX_FILE_MB) * MB;

export interface DeclaredFile {
  kind: UploadKind;
  originalName: string;
  sizeBytes: number;
}

// Problem with one declared file, or null
export function fileProblem(f: DeclaredFile): string | null {
  const name = f.originalName.toLowerCase();
  if (!EXTENSIONS[f.kind].some((ext) => name.endsWith(ext)))
    return `${f.originalName}: a ${f.kind === "xref_zip" ? "xref ZIP" : f.kind.toUpperCase()} must be ${EXTENSIONS[f.kind].join(" or ")}.`;
  if (f.sizeBytes > maxBytes(f.kind))
    return `${f.originalName} is larger than ${maxBytes(f.kind) / MB} MB.`;
  return null;
}

// Exactly one PDF, at most one DWG and one xref ZIP
export function setProblem(files: DeclaredFile[]): string | null {
  const count = (k: UploadKind) => files.filter((f) => f.kind === k).length;
  if (count("pdf") !== 1) return "Exactly one PDF is required.";
  if (count("dwg") > 1) return "At most one DWG or DXF.";
  if (count("xref_zip") > 1) return "At most one xref ZIP.";
  return files.map(fileProblem).find(Boolean) ?? null;
}

const SIGNATURES: Partial<Record<UploadKind, string>> = {
  pdf: "%PDF-",
  dwg: "AC10",
  xref_zip: "PK",
};

// First bytes match the kind. DXF is text, so it is exempt
export function signatureOk(kind: UploadKind, originalName: string, head: Uint8Array): boolean {
  if (kind === "dwg" && originalName.toLowerCase().endsWith(".dxf")) return true;
  const expected = SIGNATURES[kind];
  return !expected || Buffer.from(head).toString("latin1").startsWith(expected);
}
