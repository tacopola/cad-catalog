import crypto from "node:crypto";
import { degrees, PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  applyMatrix,
  cornerOrigin,
  stampDate,
  stampGeometry,
  stampPdf,
  visualMatrix,
} from "./stamp";

const MM = 72 / 25.4;
const A3 = [297 * MM, 420 * MM] as const;
const A1 = [594 * MM, 841 * MM] as const;

// Where a user-space point appears on screen for each /Rotate (derived independently:
// the viewer turns the page clockwise by the rotation)
function toVisual(
  rotation: number,
  box: { x: number; y: number; width: number; height: number },
  x: number,
  y: number
) {
  const { x: x0, y: y0, width: w, height: h } = box;
  switch (rotation) {
    case 90:
      return { u: y - y0, v: x0 + w - x };
    case 180:
      return { u: x0 + w - x, v: y0 + h - y };
    case 270:
      return { u: y0 + h - y, v: x - x0 };
    default:
      return { u: x - x0, v: y - y0 };
  }
}

describe("stampGeometry", () => {
  it("clamps the QR to 18 mm on A3", () => {
    expect(stampGeometry(A3[0], A3[1]).qr / MM).toBeCloseTo(18);
  });
  it("scales the QR on A1", () => {
    expect(stampGeometry(A1[0], A1[1]).qr / MM).toBeCloseTo(594 * 0.045);
  });
  it("caps the QR at 40 mm", () => {
    expect(stampGeometry(5000, 5000).qr / MM).toBeCloseTo(40);
  });
  it("insets the box by 2% of the shorter side", () => {
    expect(stampGeometry(A1[1], A1[0]).inset).toBeCloseTo(A1[0] * 0.02);
  });
});

describe("visualMatrix", () => {
  const box = { x: 10, y: 20, width: 600, height: 400 };
  for (const rotation of [0, 90, 180, 270]) {
    it(`maps visual corners back to the screen for /Rotate ${rotation}`, () => {
      const { matrix, width, height } = visualMatrix(box, rotation);
      for (const [u, v] of [
        [0, 0],
        [width, 0],
        [0, height],
        [width, height],
        [width - 50, height - 30],
      ]) {
        const p = applyMatrix(matrix, u, v);
        const back = toVisual(rotation, box, p.x, p.y);
        expect(back.u).toBeCloseTo(u);
        expect(back.v).toBeCloseTo(v);
      }
    });
  }
  it("swaps width and height for quarter turns", () => {
    expect(visualMatrix(box, 90)).toMatchObject({ width: 400, height: 600 });
    expect(visualMatrix(box, 270)).toMatchObject({ width: 400, height: 600 });
  });
});

describe("cornerOrigin", () => {
  const page = { width: 1000, height: 800 };
  const stamp = { width: 200, height: 100 };
  it("places each corner", () => {
    expect(cornerOrigin("top_right", page, stamp, 10)).toEqual({ x: 790, y: 690 });
    expect(cornerOrigin("top_left", page, stamp, 10)).toEqual({ x: 10, y: 690 });
    expect(cornerOrigin("bottom_right", page, stamp, 10)).toEqual({ x: 790, y: 10 });
    expect(cornerOrigin("bottom_left", page, stamp, 10)).toEqual({ x: 10, y: 10 });
  });
});

describe("stampPdf", () => {
  async function fixture() {
    const doc = await PDFDocument.create();
    doc.addPage([A3[0], A3[1]]);
    const rotated = doc.addPage([A1[1], A1[0]]);
    rotated.setRotation(degrees(90));
    return doc.save();
  }

  it("stamps every page and leaves the original untouched", async () => {
    const input = await fixture();
    const before = crypto.createHash("sha256").update(input).digest("hex");
    const data = {
      drawingNo: "P2401-ST-SD-L03-0012",
      revCode: "R1",
      issuedDate: "17 NOV 2026",
      qrUrl: "https://drawings.example.com/check/abc",
      corner: "top_right" as const,
    };
    const out = await stampPdf(input, data);
    expect(crypto.createHash("sha256").update(input).digest("hex")).toBe(before);

    const doc = await PDFDocument.load(out);
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getPage(1).getRotation().angle).toBe(90);
    expect(out.length).toBeGreaterThan(input.length);

    const marked = await stampPdf(input, {
      ...data,
      mark: { kind: "superseded", byRev: "R2", onDate: "18 NOV 2026" },
    });
    expect((await PDFDocument.load(marked)).getPageCount()).toBe(2);
  });

  it("refuses encrypted or broken PDFs", async () => {
    await expect(stampPdf(new TextEncoder().encode("not a pdf"), {} as never)).rejects.toThrow();
  });
});

describe("stampDate", () => {
  it("formats in the company time zone", () => {
    // 20:00 UTC is the next day in Singapore
    expect(stampDate(new Date("2026-11-17T20:00:00Z"), "Asia/Singapore")).toBe("18 NOV 2026");
  });
});
