import { describe, expect, it } from "vitest";
import { markerRows } from "../src/mindmap/flow/markerRows";

describe("markerRows", () => {
  it("centres tiles in one row while there is room", () => {
    expect(markerRows(["⭐", "🚩"], 200)).toEqual([
      { icon: "⭐", row: 0, x: -15, w: 14 },
      { icon: "🚩", row: 0, x: 1, w: 14 },
    ]);
  });

  it("wraps words to the next row, none wider than the topic or over another", () => {
    const placed = markerRows(["Checkbox-checked", "C_SYMBOL_PHONE", "⭐"], 100);
    expect(placed.map((m) => m.row)).toEqual([0, 1, 2]);
    for (const m of placed) expect([m.x >= -50, m.x + m.w <= 50]).toEqual([true, true]);
  });

  it("goes by the widths on the canvas when it has them", () => {
    const [bomb, star] = markerRows(["Bomb", "⭐"], 100, [40, 14]);
    expect([bomb.w, star.x]).toEqual([40, bomb.x + 42]);
  });
});
