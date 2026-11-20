import { describe, expect, it } from "vitest";
import { displayName, inHouseNumber, LEVEL_RE, nextRevCode, REV_RE } from "./naming";

describe("inHouseNumber", () => {
  it("pads the sequence and uppercases", () => {
    expect(inHouseNumber("p2401", "st", "sd", "l03", 12)).toBe("P2401-ST-SD-L03-0012");
    expect(inHouseNumber("P2401", "AR", "AB", "ZZ", 10234)).toBe("P2401-AR-AB-ZZ-10234");
  });
});

describe("nextRevCode", () => {
  it("starts at R0", () => expect(nextRevCode([])).toBe("R0"));
  it("increments the highest R<n>", () => expect(nextRevCode(["R0", "r2", "R1"])).toBe("R3"));
  it("ignores codes that are not R<n>", () => expect(nextRevCode(["A", "B"])).toBe("R0"));
});

describe("displayName", () => {
  it("builds the official names", () => {
    expect(displayName("P2401-ST-SD-L03-0012", "R1", "dwg")).toBe("P2401-ST-SD-L03-0012_R1.dwg");
    expect(displayName("A-101", "B", "pdf")).toBe("A-101_B.pdf");
    expect(displayName("A-101", "B", "pdf_stamped")).toBe("A-101_B.pdf");
    expect(displayName("A-101", "B", "xref_zip")).toBe("A-101_B_xrefs.zip");
    expect(displayName("A-101", "B", "dwg", "plan.DXF")).toBe("A-101_B.dxf");
  });
  it("replaces unsafe characters", () => {
    expect(displayName("AR/101 A", "C.1", "pdf")).toBe("AR-101-A_C.1.pdf");
    expect(displayName('X"\r\n', "1", "pdf")).toBe("X---_1.pdf");
  });
});

describe("patterns", () => {
  it("levels", () => {
    for (const ok of ["L01", "B1", "RF", "ZZ"]) expect(LEVEL_RE.test(ok)).toBe(true);
    for (const bad of ["L-01", "LEVEL", ""]) expect(LEVEL_RE.test(bad)).toBe(false);
  });
  it("revision codes", () => {
    expect(REV_RE.test("R10")).toBe(true);
    expect(REV_RE.test("R 1")).toBe(false);
  });
});
