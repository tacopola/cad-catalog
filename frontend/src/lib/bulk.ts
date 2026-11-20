import { kindOf } from "./domain";

export interface FileGroup<F> {
  // Base filename (without extension), as the PDF spells it if there is one
  base: string;
  pdf?: F;
  dwg?: F;
  xref_zip?: F;
  // Two files of the same kind for one base, e.g. A-101.dwg and A-101.dxf
  problems: string[];
}

const baseOf = (name: string) => name.replace(/\.[^.]+$/, "");

// Pairs files by base name, ignoring case and extension: one PDF, an optional DWG/DXF
// and an optional ZIP become one row. Files of other types are returned separately
export function pairFiles<F extends { name: string }>(files: F[]) {
  const groups = new Map<string, FileGroup<F>>();
  const unsupported: F[] = [];
  for (const file of files) {
    const kind = kindOf(file.name);
    if (!kind) {
      unsupported.push(file);
      continue;
    }
    const base = baseOf(file.name).trim();
    const key = base.toLowerCase();
    const group = groups.get(key) ?? { base, problems: [] };
    if (group[kind])
      group.problems.push(
        `Two ${kind === "xref_zip" ? "ZIP" : kind.toUpperCase()} files for ${base}`
      );
    else group[kind] = file;
    if (kind === "pdf") group.base = base;
    groups.set(key, group);
  }
  return { groups: [...groups.values()], unsupported };
}

// Best guess at a consultant number and revision from a filename. Splits on the last
// _REV, -REV or " REV" (then on the last "_"), keeping the right part as the revision if it
// is 1 to 4 characters. Otherwise the whole name is the number. The user confirms it
export function parseDrawingName(base: string): { drawingNo: string; revCode: string } {
  const name = base.trim();
  const m =
    /^(.+?)[_\- ]REV[_\- .]?([A-Z0-9]{1,4})$/i.exec(name) ?? /^(.+)_([A-Z0-9]{1,4})$/i.exec(name);
  if (m && m[1].trim())
    return { drawingNo: m[1].trim().toUpperCase(), revCode: m[2].toUpperCase() };
  return { drawingNo: name.toUpperCase(), revCode: "" };
}
