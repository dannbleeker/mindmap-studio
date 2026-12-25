import { describe, expect, it } from "vitest";
import {
  emojiToMindManagerIcon,
  markerAnswersTo,
  markerImage,
  mergeMarkers,
  mindManagerIconToEmoji,
} from "../src/icons";
import { emojiToXmindMarker, xmindMarkerToEmoji } from "../src/io/xmind";

describe("mindManagerIconToEmoji", () => {
  it("maps common stock-icon names to emoji (case-insensitive)", () => {
    expect(mindManagerIconToEmoji("ThumbsUp")).toBe("👍");
    expect(mindManagerIconToEmoji("priority1")).toBe("1️⃣");
    expect(mindManagerIconToEmoji("Flag")).toBe("🚩");
    expect(mindManagerIconToEmoji("FlagYellow")).toBe("🚩");
    expect(mindManagerIconToEmoji("Prio2")).toBe("2️⃣");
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

describe("markerAnswersTo", () => {
  it("matches a marker by itself or by name, and nothing by punctuation alone", () => {
    expect(markerAnswersTo("⭐", "⭐")).toBe(true);
    expect(markerAnswersTo("🚩", "flag")).toBe(true);
    expect(markerAnswersTo("🫥", "-")).toBe(false);
    expect(markerAnswersTo("🫥", "")).toBe(false);
  });
});

describe("markers named after built-in object members", () => {
  it("are unknown markers like any other", () => {
    for (const name of ["constructor", "toString", "__proto__"]) {
      expect(mindManagerIconToEmoji(name)).toBe(name);
      expect(emojiToMindManagerIcon(name)).toBeNull();
      expect(markerImage(name)).toBeNull();
      expect(xmindMarkerToEmoji(name)).toBe(name);
      expect(emojiToXmindMarker(name)).toBeNull();
    }
  });
});
