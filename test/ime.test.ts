// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { ignoreComposingKeys } from "../src/ime";

describe("ignoreComposingKeys", () => {
  it("hides composition keydowns from the app, and only those", () => {
    ignoreComposingKeys();
    const onKey = vi.fn();
    document.addEventListener("keydown", onKey);
    const press = (init: KeyboardEventInit) =>
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true, ...init }),
      );
    press({ isComposing: true });
    press({ keyCode: 229 }); // Safari's confirming Enter
    expect(onKey).not.toHaveBeenCalled();
    press({});
    expect(onKey).toHaveBeenCalledTimes(1);
  });
});
