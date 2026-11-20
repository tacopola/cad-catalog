// Drawing numbers, revision codes and official filenames. Change a convention here only.

export const normalize = (s: string) => s.trim().toUpperCase();

export const LEVEL_RE = /^[A-Z0-9]{1,4}$/;
// Consultant numbers and revisions: as printed on the title block
export const CONSULTANT_NO_RE = /^[A-Z0-9\-_./ ]{1,60}$/;
export const CONSULTANT_REV_RE = /^[A-Z0-9\-_./ ]{1,10}$/;
// In-house revision codes (a user override must match too)
export const REV_RE = /^[A-Z0-9.]{1,10}$/;

// {project}-{discipline}-{type}-{level}-{sequence}, e.g. P2401-ST-SD-L03-0012
export function inHouseNumber(
  projectCode: string,
  disciplineCode: string,
  typeCode: string,
  level: string,
  seq: number
) {
  return [projectCode, disciplineCode, typeCode, level, String(seq).padStart(4, "0")]
    .map(normalize)
    .join("-");
}

// R0 first, then one more than the highest R<n> used so far
export function nextRevCode(existing: string[]): string {
  const numbers = existing
    .map((c) => /^R(\d+)$/.exec(normalize(c))?.[1])
    .filter((n): n is string => n !== undefined)
    .map(Number);
  return numbers.length ? `R${Math.max(...numbers) + 1}` : "R0";
}

const safe = (s: string) => s.replace(/[^A-Za-z0-9._-]/g, "-");

const EXTENSIONS = { pdf: "pdf", pdf_stamped: "pdf", xref_zip: "zip" } as const;

// {drawingNo}_{revCode}.{ext}; the xref ZIP gets _xrefs. DWG keeps .dwg or .dxf
export function displayName(
  drawingNo: string,
  revCode: string,
  kind: "dwg" | "pdf" | "pdf_stamped" | "xref_zip",
  originalName = ""
) {
  const ext =
    kind === "dwg"
      ? originalName.toLowerCase().endsWith(".dxf")
        ? "dxf"
        : "dwg"
      : EXTENSIONS[kind];
  const suffix = kind === "xref_zip" ? "_xrefs" : "";
  return safe(`${drawingNo}_${revCode}${suffix}.${ext}`);
}
