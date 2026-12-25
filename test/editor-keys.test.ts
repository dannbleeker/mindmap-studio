import { type Mock, describe, expect, it, vi } from "vitest";
import {
  type EditorKeyActions,
  type EditorKeyEvent,
  handleEditorKeyDown,
} from "../src/mindmap/flow/editorKeys";

// Pins the inline topic-editor keyboard routing (extracted from TopicNode) so later branches — e.g. a
// slash-command menu — can't silently regress Enter/Tab/Escape/formatting.

const ev = (over: Partial<EditorKeyEvent>): EditorKeyEvent => ({
  key: "",
  ctrlKey: false,
  metaKey: false,
  preventDefault: vi.fn(),
  ...over,
});

// Typed per action: vitest 4's bare `vi.fn()` mock no longer satisfies a typed callback signature.
const actions = (): EditorKeyActions & {
  format: Mock<EditorKeyActions["format"]>;
  commitAndAdd: Mock<EditorKeyActions["commitAndAdd"]>;
  save: Mock<EditorKeyActions["save"]>;
  cancel: Mock<EditorKeyActions["cancel"]>;
} => ({
  format: vi.fn<EditorKeyActions["format"]>(),
  commitAndAdd: vi.fn<EditorKeyActions["commitAndAdd"]>(),
  save: vi.fn<EditorKeyActions["save"]>(),
  cancel: vi.fn<EditorKeyActions["cancel"]>(),
});

describe("handleEditorKeyDown", () => {
  it("writes the text on Ctrl+S and leaves the key to the app", () => {
    const a = actions();
    const e = ev({ key: "s", ctrlKey: true });
    expect(handleEditorKeyDown(e, a)).toBe(false);
    expect(a.save).toHaveBeenCalledOnce();
    expect(a.cancel).not.toHaveBeenCalled();
    expect(e.preventDefault).not.toHaveBeenCalled();
  });

  // The router now dispatches the SEMANTIC tag richTextCommands applies (b/i/u), not the old
  // execCommand verb (bold/italic/underline) — the key letter is itself the tag.
  it("maps Ctrl/Cmd + B / I / U to the matching format tag", () => {
    for (const [key, cmd] of [
      ["b", "b"],
      ["i", "i"],
      ["u", "u"],
    ] as const) {
      const a = actions();
      const e = ev({ key, ctrlKey: true });
      expect(handleEditorKeyDown(e, a)).toBe(true);
      expect(e.preventDefault).toHaveBeenCalled();
      expect(a.format).toHaveBeenCalledWith(cmd);
      // Cmd (metaKey) works too, and is case-insensitive.
      const a2 = actions();
      handleEditorKeyDown(ev({ key: key.toUpperCase(), metaKey: true }), a2);
      expect(a2.format).toHaveBeenCalledWith(cmd);
    }
  });

  it("commits + adds a sibling on Enter and a child on Tab", () => {
    const a = actions();
    expect(handleEditorKeyDown(ev({ key: "Enter" }), a)).toBe(true);
    expect(a.commitAndAdd).toHaveBeenCalledWith("sibling");

    const b = actions();
    expect(handleEditorKeyDown(ev({ key: "Tab" }), b)).toBe(true);
    expect(b.commitAndAdd).toHaveBeenCalledWith("child");
  });

  it("cancels on Escape", () => {
    const a = actions();
    const e = ev({ key: "Escape" });
    expect(handleEditorKeyDown(e, a)).toBe(true);
    expect(e.preventDefault).toHaveBeenCalled();
    expect(a.cancel).toHaveBeenCalled();
  });

  it("falls through (returns false, no preventDefault) for ordinary typing", () => {
    const a = actions();
    const e = ev({ key: "a" });
    expect(handleEditorKeyDown(e, a)).toBe(false);
    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(a.format).not.toHaveBeenCalled();
    expect(a.commitAndAdd).not.toHaveBeenCalled();
    expect(a.cancel).not.toHaveBeenCalled();
  });

  it("does not treat a plain b/i/u (no modifier) as a format command", () => {
    const a = actions();
    expect(handleEditorKeyDown(ev({ key: "b" }), a)).toBe(false);
    expect(a.format).not.toHaveBeenCalled();
  });
});
