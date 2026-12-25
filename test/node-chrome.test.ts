import { describe, expect, it } from "vitest";
import {
  FIT_MAX_ZOOM,
  affordanceScale,
  popoverAlign,
  popoverShift,
  showNodeAffordances,
} from "../src/mindmap/flow/nodeChrome";

describe("showNodeAffordances", () => {
  it("shows on hover, never while editing", () => {
    expect(showNodeAffordances(true, false)).toBe(true);
    expect(showNodeAffordances(true, true)).toBe(false);
  });

  it("does not show for selection alone — the action bar is the one selection layer", () => {
    expect(showNodeAffordances(false, false)).toBe(false);
  });
});

describe("popoverAlign", () => {
  // A 412px phone pane and the ~300px touch action bar.
  it("centres the bar over a node with room on both sides", () => {
    expect(popoverAlign(180, 240, 412, 300)).toBe("center"); // 1000px pane: plenty of room
    expect(popoverAlign(480, 520, 1000, 300)).toBe("center");
  });

  it("anchors to the node's right edge near the pane's right edge (the phone repro)", () => {
    // The 64px topic at x=338 whose centred bar ran to x=498 on a 412px screen.
    expect(popoverAlign(338, 402, 412, 300)).toBe("end");
  });

  it("anchors to the node's left edge near the pane's left edge", () => {
    expect(popoverAlign(10, 70, 412, 300)).toBe("start");
  });
});

describe("popoverShift", () => {
  it("brings the bar into a phone's pane from a node with too little room on either side", () => {
    expect(popoverAlign(241, 295, 390, 340)).toBe("end");
    expect(popoverShift(241, 295, 390, 340)).toBe(49); // from -45 to 4
    expect(popoverShift(113, 192, 390, 340)).toBe(-67); // from 113 to 46, ending 4 from the edge
  });

  it("doesn't push a bar shorter than the most it can be past the other edge", () => {
    const right = 235;
    expect(right + popoverShift(140, right, 320, 340)).toBeLessThanOrEqual(316);
  });

  it("leaves a bar that fits, and one whose node is out of view", () => {
    expect(popoverShift(480, 520, 1000, 300)).toBe(0);
    expect(popoverShift(900, 960, 1000, 300)).toBe(0);
    expect(popoverShift(-300, -200, 390, 340)).toBe(0);
  });
});

describe("affordanceScale", () => {
  it("counter-scales when zoomed in so affordances keep their screen size", () => {
    expect(affordanceScale(3)).toBeCloseTo(1 / 3);
    expect(affordanceScale(1.5)).toBeCloseTo(2 / 3);
  });

  it("is 1 at or below 100% — affordances shrink with the map rather than burying small topics", () => {
    expect(affordanceScale(1)).toBe(1);
    expect(affordanceScale(0.4)).toBe(1);
  });
});

describe("FIT_MAX_ZOOM", () => {
  it("keeps a whole-map fit at or below natural size (a tiny map used to open at 300%)", () => {
    expect(FIT_MAX_ZOOM).toBeLessThanOrEqual(1);
  });
});
