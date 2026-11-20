import { describe, expect, it } from "vitest";
import { fileProblem, setProblem, signatureOk } from "./file-rules";

const pdf = { kind: "pdf" as const, originalName: "A-101.pdf", sizeBytes: 1000 };

describe("file rules", () => {
  it("needs exactly one PDF", () => {
    expect(setProblem([])).toMatch(/PDF/);
    expect(setProblem([pdf, pdf])).toMatch(/PDF/);
    expect(setProblem([pdf])).toBeNull();
  });
  it("one DWG and one ZIP at most", () => {
    const dwg = { kind: "dwg" as const, originalName: "a.dwg", sizeBytes: 1 };
    expect(setProblem([pdf, dwg, dwg])).toMatch(/DWG/);
  });
  it("checks extensions case-insensitively", () => {
    expect(fileProblem({ ...pdf, originalName: "A.PDF" })).toBeNull();
    expect(fileProblem({ ...pdf, originalName: "A.dwg" })).toMatch(/must be/);
    expect(fileProblem({ kind: "dwg", originalName: "x.DXF", sizeBytes: 1 })).toBeNull();
  });
  it("checks size limits (PDF 100 MB by default)", () => {
    expect(fileProblem({ ...pdf, sizeBytes: 101 * 1024 * 1024 })).toMatch(/larger/);
    expect(
      fileProblem({ kind: "dwg", originalName: "a.dwg", sizeBytes: 101 * 1024 * 1024 })
    ).toBeNull();
  });
  it("checks file signatures", () => {
    const enc = (s: string) => new TextEncoder().encode(s);
    expect(signatureOk("pdf", "a.pdf", enc("%PDF-1.7"))).toBe(true);
    expect(signatureOk("pdf", "a.pdf", enc("<html>"))).toBe(false);
    expect(signatureOk("dwg", "a.dwg", enc("AC1032"))).toBe(true);
    expect(signatureOk("dwg", "a.dxf", enc("0\nSECTION"))).toBe(true);
    expect(signatureOk("xref_zip", "x.zip", enc("PK\u0003\u0004"))).toBe(true);
  });
});
