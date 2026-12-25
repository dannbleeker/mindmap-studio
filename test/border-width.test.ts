import { expect, it } from "vitest";
import { borderWidth } from "../src/mindmap/flow/geometry";

it("reads the width of a border shorthand, 0 too", () => {
  expect(borderWidth("0px solid #ff0000")).toBe(0);
  expect(borderWidth("3px dashed #ff0000")).toBe(3);
  expect(borderWidth("solid #ff0000")).toBe(2);
});
