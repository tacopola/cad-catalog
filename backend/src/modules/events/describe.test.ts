import { describe, expect, it } from "vitest";
import { describeEvent } from "./describe";

describe("describeEvent", () => {
  it("issue with supersede", () =>
    expect(
      describeEvent({
        type: "revision.issued",
        userName: "Maria",
        meta: { revCode: "R2", supersededRevCode: "R1" },
      })
    ).toBe("Maria issued R2, superseding R1"));
  it("return with comment", () =>
    expect(
      describeEvent({
        type: "revision.returned",
        userName: "Ken",
        meta: { revCode: "R0", note: "fix grid" },
      })
    ).toBe('Ken returned R0: "fix grid"'));
  it("system events", () =>
    expect(
      describeEvent({
        type: "revision.superseded",
        userName: null,
        meta: { revCode: "R1", supersededByRevCode: "R2" },
      })
    ).toBe("R1 was superseded by R2"));
  it("unknown types still read", () =>
    expect(describeEvent({ type: "x.y", userName: "A", meta: {} })).toBe("A: x.y"));
});
