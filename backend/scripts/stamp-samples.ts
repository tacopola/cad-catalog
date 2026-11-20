// Writes stamped sample PDFs to ./stamp-samples so the layout can be checked by eye
// (and the QR scanned with a phone). Run: npm run stamp:samples
import fs from "node:fs/promises";
import path from "node:path";
import { degrees, PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { stampPdf, type StampCorner } from "../src/lib/stamp";

const MM = 72 / 25.4;
const SIZES = { A1: [841, 594], A3: [420, 297] } as const;
const out = path.resolve(import.meta.dirname, "../stamp-samples");

async function drawing(size: keyof typeof SIZES, rotate: number) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const [w, h] = SIZES[size];
  // Landscape sheet; a rotated sample stores it portrait and sets /Rotate
  const page = rotate ? doc.addPage([h * MM, w * MM]) : doc.addPage([w * MM, h * MM]);
  if (rotate) page.setRotation(degrees(rotate));
  const { width, height } = page.getSize();
  for (let x = 20; x < width; x += 40)
    page.drawLine({ start: { x, y: 0 }, end: { x, y: height }, color: rgb(0.85, 0.85, 0.9) });
  page.drawText(`${size} sample sheet, /Rotate ${rotate}`, { x: 40, y: 40, size: 24, font });
  return doc.save();
}

const samples: {
  name: string;
  size: keyof typeof SIZES;
  rotate: number;
  corner: StampCorner;
  mark?: "superseded" | "withdrawn";
}[] = [
  { name: "A1-top-right", size: "A1", rotate: 0, corner: "top_right" },
  { name: "A3-top-right", size: "A3", rotate: 0, corner: "top_right" },
  { name: "A3-bottom-left", size: "A3", rotate: 0, corner: "bottom_left" },
  { name: "A1-rotated-90-top-right", size: "A1", rotate: 90, corner: "top_right" },
  { name: "A3-rotated-270-top-left", size: "A3", rotate: 270, corner: "top_left" },
  { name: "A1-superseded", size: "A1", rotate: 0, corner: "top_right", mark: "superseded" },
  { name: "A3-withdrawn", size: "A3", rotate: 0, corner: "bottom_right", mark: "withdrawn" },
];

await fs.mkdir(out, { recursive: true });
for (const s of samples) {
  const bytes = await stampPdf(await drawing(s.size, s.rotate), {
    drawingNo: "P2401-ST-SD-L03-0012",
    revCode: "R1",
    issuedDate: "17 NOV 2026",
    qrUrl: "https://drawings.example.com/check/7Yp3kQ2xVb9mN4sT1wZc0A",
    corner: s.corner,
    mark:
      s.mark === "superseded"
        ? { kind: "superseded", byRev: "R2", onDate: "18 NOV 2026" }
        : s.mark === "withdrawn"
          ? { kind: "withdrawn" }
          : undefined,
  });
  await fs.writeFile(path.join(out, `${s.name}.pdf`), bytes);
  console.log(`wrote stamp-samples/${s.name}.pdf`);
}
