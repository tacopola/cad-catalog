import {
  concatTransformationMatrix,
  degrees,
  PDFDocument,
  type PDFFont,
  type PDFPage,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  StandardFonts,
} from "pdf-lib";
import QRCode from "qrcode";

export type StampCorner = "top_right" | "top_left" | "bottom_right" | "bottom_left";

export interface StampData {
  drawingNo: string;
  revCode: string;
  // Already formatted, e.g. "17 NOV 2026"
  issuedDate: string;
  qrUrl: string;
  corner: StampCorner;
  // Superseded or withdrawn copies get a red line and a diagonal watermark
  mark?: { kind: "superseded"; byRev: string; onDate: string } | { kind: "withdrawn" };
}

const MM = 72 / 25.4;
const RED = rgb(0.8, 0.1, 0.1);
const INK = rgb(0.1, 0.1, 0.1);

type Matrix = [number, number, number, number, number, number];
interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Maps "visual" coordinates (the page as displayed, origin bottom-left, y up) to the page's
// user space, for each /Rotate value. Drawing inside this matrix keeps the stamp upright
// and in the visual corner however the page is rotated
export function visualMatrix(
  box: Box,
  rotation: number
): { matrix: Matrix; width: number; height: number } {
  const { x, y, width: w, height: h } = box;
  switch (((rotation % 360) + 360) % 360) {
    case 90:
      return { matrix: [0, 1, -1, 0, x + w, y], width: h, height: w };
    case 180:
      return { matrix: [-1, 0, 0, -1, x + w, y + h], width: w, height: h };
    case 270:
      return { matrix: [0, -1, 1, 0, x, y + h], width: h, height: w };
    default:
      return { matrix: [1, 0, 0, 1, x, y], width: w, height: h };
  }
}

export const applyMatrix = ([a, b, c, d, e, f]: Matrix, u: number, v: number) => ({
  x: a * u + c * v + e,
  y: b * u + d * v + f,
});

// QR side: 4.5% of the shorter visual side, clamped to 18-40 mm. Box inset: 2%
export function stampGeometry(visualWidth: number, visualHeight: number) {
  const shorter = Math.min(visualWidth, visualHeight);
  const qr = Math.min(Math.max(shorter * 0.045, 18 * MM), 40 * MM);
  return { qr, inset: shorter * 0.02, pad: qr * 0.08, fontSize: qr * 0.15 };
}

// Lower-left corner of a box of this size in the chosen visual corner
export function cornerOrigin(
  corner: StampCorner,
  page: { width: number; height: number },
  box: { width: number; height: number },
  inset: number
) {
  const right = corner.endsWith("right");
  const top = corner.startsWith("top");
  return {
    x: right ? page.width - inset - box.width : inset,
    y: top ? page.height - inset - box.height : inset,
  };
}

function drawQr(page: PDFPage, text: string, x: number, y: number, side: number) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
  const n = modules.size;
  // 2-module quiet zone inside the square; the white box adds more around it
  const cell = side / (n + 4);
  for (let row = 0; row < n; row++) {
    // Merge runs of dark modules into one rectangle
    let start = -1;
    for (let col = 0; col <= n; col++) {
      const dark = col < n && modules.get(row, col);
      if (dark && start < 0) start = col;
      if (!dark && start >= 0) {
        page.drawRectangle({
          x: x + (start + 2) * cell,
          y: y + side - (row + 3) * cell,
          width: (col - start) * cell,
          height: cell,
          color: INK,
        });
        start = -1;
      }
    }
  }
}

function drawWatermark(page: PDFPage, font: PDFFont, word: string, width: number, height: number) {
  const angle = Math.atan2(height, width);
  const diagonal = Math.hypot(width, height);
  const size = Math.min((diagonal * 0.6) / font.widthOfTextAtSize(word, 1), height * 0.25);
  const textWidth = font.widthOfTextAtSize(word, size);
  // Centre the baseline's midpoint on the page centre
  const cx = width / 2 - (Math.cos(angle) * textWidth) / 2 + Math.sin(angle) * size * 0.35;
  const cy = height / 2 - (Math.sin(angle) * textWidth) / 2 - Math.cos(angle) * size * 0.35;
  page.drawText(word, {
    x: cx,
    y: cy,
    size,
    font,
    color: RED,
    opacity: 0.15,
    rotate: degrees((angle * 180) / Math.PI),
  });
}

// Takes the original PDF and returns a stamped copy. Never changes the input
export async function stampPdf(input: Uint8Array, data: StampData): Promise<Uint8Array> {
  const doc = await PDFDocument.load(input);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const second =
    data.mark?.kind === "superseded"
      ? `SUPERSEDED BY ${data.mark.byRev} ON ${data.mark.onDate}`
      : data.mark?.kind === "withdrawn"
        ? "WITHDRAWN"
        : "ISSUED FOR CONSTRUCTION";
  const lines: { text: string; font: PDFFont; color: ReturnType<typeof rgb> }[] = [
    { text: `${data.drawingNo}  ${data.revCode}`, font: bold, color: INK },
    { text: second, font: bold, color: data.mark ? RED : INK },
    { text: data.issuedDate, font: regular, color: INK },
    { text: "Scan to verify latest revision", font: regular, color: INK },
  ];

  for (const page of doc.getPages()) {
    const { matrix, width, height } = visualMatrix(page.getCropBox(), page.getRotation().angle);
    const { qr, inset, pad, fontSize } = stampGeometry(width, height);
    const lineHeight = qr / 4;
    const textWidth = Math.max(...lines.map((l) => l.font.widthOfTextAtSize(l.text, fontSize)));
    const box = { width: pad + qr + pad + textWidth + pad * 1.5, height: qr + pad * 2 };
    const origin = cornerOrigin(data.corner, { width, height }, box, inset);

    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...matrix));
    if (data.mark) {
      drawWatermark(
        page,
        bold,
        data.mark.kind === "superseded" ? "SUPERSEDED" : "WITHDRAWN",
        width,
        height
      );
    }
    page.drawRectangle({
      ...origin,
      ...box,
      color: rgb(1, 1, 1),
      borderColor: INK,
      borderWidth: Math.max(0.5, qr / 120),
    });
    drawQr(page, data.qrUrl, origin.x + pad, origin.y + pad, qr);
    const textX = origin.x + pad + qr + pad;
    lines.forEach((line, i) => {
      page.drawText(line.text, {
        x: textX,
        y:
          origin.y + pad + qr - lineHeight * (i + 1) + (lineHeight - fontSize) / 2 + fontSize * 0.2,
        size: fontSize,
        font: line.font,
        color: line.color,
      });
    });
    page.pushOperators(popGraphicsState());
  }

  return doc.save();
}

// "17 NOV 2026" in the company time zone
export function stampDate(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone,
  })
    .format(date)
    .toUpperCase();
}
