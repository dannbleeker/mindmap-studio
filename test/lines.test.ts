import { describe, expect, it } from "vitest";
import { oneLine, withoutLastBreaks } from "../src/io/lines";

describe("lines", () => {
  it("puts a text on one line and leaves other gaps as they are", () => {
    expect(oneLine("a  \n\n b  c")).toBe("a b  c");
  });

  it("takes the line breaks off the end only", () => {
    expect(withoutLastBreaks("\na\nb\n\n")).toBe("\na\nb");
    expect(withoutLastBreaks("\n\n")).toBe("");
  });
});
