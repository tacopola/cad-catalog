import { describe, expect, it } from "vitest";
import { pairFiles, parseDrawingName } from "./bulk";

const f = (name: string) => ({ name });

describe("parseDrawingName", () => {
  it.each([
    ["A-101_B", "A-101", "B"],
    ["A-101_REV_B", "A-101", "B"],
    ["A-101-revC", "A-101", "C"],
    ["A-101 Rev 02", "A-101", "02"],
    ["ar-101_rev.c", "AR-101", "C"],
    ["S_200_01_C02", "S_200_01", "C02"],
    ["Level 3 plan_P1", "LEVEL 3 PLAN", "P1"],
    ["A-101", "A-101", ""],
    ["Plan_final", "PLAN_FINAL", ""],
    ["_B", "_B", ""],
    ["  M-300_r1  ", "M-300", "R1"],
  ])("%s", (input, drawingNo, revCode) => {
    expect(parseDrawingName(input)).toEqual({ drawingNo, revCode });
  });
});

describe("pairFiles", () => {
  it("pairs by base name ignoring case and extension", () => {
    const { groups, unsupported } = pairFiles([
      f("A-101_B.PDF"),
      f("a-101_b.dwg"),
      f("A-101_B.zip"),
      f("A-102_B.pdf"),
      f("notes.txt"),
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({
      base: "A-101_B",
      pdf: { name: "A-101_B.PDF" },
      dwg: { name: "a-101_b.dwg" },
      xref_zip: { name: "A-101_B.zip" },
    });
    expect(groups[1].dwg).toBeUndefined();
    expect(unsupported.map((u) => u.name)).toEqual(["notes.txt"]);
  });
  it("flags two files of the same kind", () => {
    const { groups } = pairFiles([f("A.dwg"), f("A.DXF"), f("A.pdf")]);
    expect(groups[0].problems).toHaveLength(1);
  });
  it("keeps a DWG without a PDF as its own row", () => {
    const { groups } = pairFiles([f("B 200.dwg")]);
    expect(groups[0].base).toBe("B 200");
    expect(groups[0].pdf).toBeUndefined();
  });
});
