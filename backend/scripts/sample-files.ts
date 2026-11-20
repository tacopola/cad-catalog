// Writes fake drawing files to try the upload screens: PDFs that look like sheets, plus
// DWG and ZIP stand-ins with the right file signatures. Run: npm run sample-files [dir]
import fs from "node:fs/promises";
import path from "node:path";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";

const out = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, "../../sample-files"));
const MM = 72 / 25.4;

async function sheet(drawingNo: string, rev: string, title: string, size: "A1" | "A3") {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const [w, h] = size === "A1" ? [841 * MM, 594 * MM] : [420 * MM, 297 * MM];
  const page = doc.addPage([w, h]);
  const m = 10 * MM;
  page.drawRectangle({
    x: m,
    y: m,
    width: w - 2 * m,
    height: h - 2 * m,
    borderColor: rgb(0, 0, 0),
    borderWidth: 1.5,
  });
  // A rough grid so it looks like a plan
  for (let x = m + 40 * MM; x < w - m - 180 * MM; x += 30 * MM)
    page.drawLine({
      start: { x, y: m + 20 * MM },
      end: { x, y: h - m - 20 * MM },
      color: rgb(0.6, 0.6, 0.75),
      dashArray: [6, 4],
    });
  for (let y = m + 30 * MM; y < h - m - 20 * MM; y += 30 * MM)
    page.drawLine({
      start: { x: m + 20 * MM, y },
      end: { x: w - m - 190 * MM, y },
      color: rgb(0.6, 0.6, 0.75),
      dashArray: [6, 4],
    });
  // Title block, bottom right
  const tb = { x: w - m - 170 * MM, y: m, width: 170 * MM, height: 50 * MM };
  page.drawRectangle({ ...tb, borderColor: rgb(0, 0, 0), borderWidth: 1 });
  page.drawText(title.toUpperCase(), { x: tb.x + 5 * MM, y: tb.y + 36 * MM, size: 14, font: bold });
  page.drawText(`DRAWING NO: ${drawingNo}`, {
    x: tb.x + 5 * MM,
    y: tb.y + 24 * MM,
    size: 12,
    font,
  });
  page.drawText(`REV: ${rev}`, { x: tb.x + 5 * MM, y: tb.y + 14 * MM, size: 12, font });
  page.drawText(`SHEET ${size} · SAMPLE FOR TESTING`, {
    x: tb.x + 5 * MM,
    y: tb.y + 5 * MM,
    size: 9,
    font,
  });
  return doc.save();
}

// "AC1032" is the AutoCAD 2018 DWG header; the rest is filler
const dwg = (label: string) =>
  Buffer.concat([Buffer.from("AC1032"), Buffer.alloc(2048, 0), Buffer.from(label)]);
// An empty but valid ZIP archive
const zip = () => Buffer.from([0x50, 0x4b, 0x05, 0x06, ...new Array(18).fill(0)]);

const CONSULTANT = [
  // Architect (Arkitek Design Studio): numbers and revisions are in the filenames
  { file: "A-101_B", no: "A-101", rev: "B", title: "Ground floor plan", dwg: true },
  { file: "A-102_B", no: "A-102", rev: "B", title: "Level 2 floor plan", dwg: true },
  { file: "A-103_REV_C", no: "A-103", rev: "C", title: "Level 3 floor plan", dwg: true, zip: true },
  { file: "A-201 Rev 01", no: "A-201", rev: "01", title: "North elevation" },
  // Structural (Structura Engineers)
  { file: "S-200_P1", no: "S-200", rev: "P1", title: "Foundation layout", dwg: true },
  { file: "S-301-revA", no: "S-301", rev: "A", title: "Level 3 beam layout", dwg: true },
  // M&E (MEP Consult): no revision in the name, so the bulk grid asks for it
  { file: "M-401", no: "M-401", rev: "T1", title: "Ventilation layout level 1" },
];

async function main() {
  const bulk = path.join(out, "bulk-consultant");
  const single = path.join(out, "single");
  await fs.mkdir(bulk, { recursive: true });
  await fs.mkdir(single, { recursive: true });

  for (const d of CONSULTANT) {
    await fs.writeFile(path.join(bulk, `${d.file}.pdf`), await sheet(d.no, d.rev, d.title, "A1"));
    if (d.dwg) await fs.writeFile(path.join(bulk, `${d.file}.dwg`), dwg(d.no));
    if (d.zip) await fs.writeFile(path.join(bulk, `${d.file}.zip`), zip());
  }

  // One-at-a-time uploads: an in-house shop drawing, its next revision, and bad files
  await fs.writeFile(
    path.join(single, "shop-drawing-L03-beams-R0.pdf"),
    await sheet("(GENERATED)", "R0", "Level 3 steel beam shop drawing", "A3")
  );
  await fs.writeFile(
    path.join(single, "shop-drawing-L03-beams-R1.pdf"),
    await sheet("(GENERATED)", "R1", "Level 3 steel beam shop drawing", "A3")
  );
  await fs.writeFile(path.join(single, "shop-drawing-L03-beams.dwg"), dwg("shop"));
  await fs.writeFile(path.join(single, "NOT-A-PDF.pdf"), "<html>this is not a PDF</html>");

  console.log(`Sample files written to ${out}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
