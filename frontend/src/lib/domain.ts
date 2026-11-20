// Mirrors the API's roles and statuses (backend/src/db/schema.ts). The API decides
// what is allowed; the UI only hides what the user can't do
export type Role = "viewer" | "uploader" | "approver" | "controller";
export type RevisionStatus = "draft" | "in_review" | "issued" | "superseded" | "void";
export type Origin = "in_house" | "consultant";
export type FileKind = "pdf" | "dwg" | "xref_zip" | "pdf_stamped";

export const ROLES: Role[] = ["viewer", "uploader", "approver", "controller"];
export const atLeast = (role: Role | null | undefined, min: Role) =>
  role != null && ROLES.indexOf(role) >= ROLES.indexOf(min);

export const ROLE_LABELS: Record<Role, string> = {
  viewer: "Viewer",
  uploader: "Uploader",
  approver: "Approver",
  controller: "Document controller",
};

export const STATUS_LABELS: Record<RevisionStatus, string> = {
  draft: "Draft",
  in_review: "In review",
  issued: "Issued for construction",
  superseded: "Superseded",
  void: "Withdrawn",
};

export const ORIGIN_LABELS: Record<Origin, string> = {
  in_house: "In-house",
  consultant: "Consultant",
};

export const KIND_LABELS: Record<FileKind, string> = {
  pdf: "PDF",
  dwg: "DWG",
  xref_zip: "Xref ZIP",
  pdf_stamped: "Stamped PDF",
};

export const LEVEL_RE = /^[A-Z0-9]{1,4}$/;

// Same limits as the API's defaults (MAX_PDF_MB, MAX_FILE_MB); the API checks again
export const MAX_BYTES: Record<"pdf" | "dwg" | "xref_zip", number> = {
  pdf: 100 * 1024 * 1024,
  dwg: 300 * 1024 * 1024,
  xref_zip: 300 * 1024 * 1024,
};
export const EXTENSIONS: Record<"pdf" | "dwg" | "xref_zip", string[]> = {
  pdf: [".pdf"],
  dwg: [".dwg", ".dxf"],
  xref_zip: [".zip"],
};

export function kindOf(name: string): "pdf" | "dwg" | "xref_zip" | null {
  const lower = name.toLowerCase();
  for (const kind of ["pdf", "dwg", "xref_zip"] as const)
    if (EXTENSIONS[kind].some((ext) => lower.endsWith(ext))) return kind;
  return null;
}

export function fileProblem(kind: "pdf" | "dwg" | "xref_zip", file: File): string | null {
  if (kindOf(file.name) !== kind) return `${file.name}: must be ${EXTENSIONS[kind].join(" or ")}`;
  if (file.size > MAX_BYTES[kind])
    return `${file.name} is larger than ${MAX_BYTES[kind] / 1024 / 1024} MB`;
  return null;
}
