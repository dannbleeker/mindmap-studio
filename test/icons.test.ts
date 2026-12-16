import { describe, expect, it } from "vitest";
import { mergeMarkers, mindManagerIconToEmoji } from "../src/icons";

describe("mindManagerIconToEmoji", () => {
  it("maps common stock-icon names to emoji (case-insensitive)", () => {
    expect(mindManagerIconToEmoji("ThumbsUp")).toBe("👍");
    expect(mindManagerIconToEmoji("priority1")).toBe("1️⃣");
    expect(mindManagerIconToEmoji("Flag")).toBe("🚩");
  });

  it("keeps unknown names as-is so nothing is lost", () => {
    expect(mindManagerIconToEmoji("SomeCustomIcon")).toBe("SomeCustomIcon");
  });
});

describe("mergeMarkers", () => {
  it("adds extra markers after the base ones, deduped", () => {
    expect(mergeMarkers(["⭐"], ["🚩", "⭐"])).toEqual(["⭐", "🚩"]);
  });
  it("lets an added grouped marker replace the base's one in that group", () => {
    expect(mergeMarkers(["🟢", "⭐"], ["🔴"])).toEqual(["⭐", "🔴"]);
    expect(mergeMarkers(["🙂"], ["👍", "🙁"])).toEqual(["👍", "🙁"]);
  });
  it("lets the last of several grouped extras win", () => {
    expect(mergeMarkers([], ["🔴", "🟢"])).toEqual(["🟢"]);
  });
});
