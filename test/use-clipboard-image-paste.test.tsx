// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import type { RefObject } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const image = vi.hoisted(() => ({ fileToMapImage: vi.fn() }));
vi.mock("../src/io/image", () => image);

import { useClipboardImagePaste } from "../src/hooks/useClipboardImagePaste";
import type { MindMapHandle } from "../src/mindmap";

// Clipboard image paste onto the selected topic — guarded by focus + the enabled flag, routed through
// the (mocked) node-image pipeline.

// The text parser is loaded on the first paste.
const flush = () =>
  act(async () => {
    await vi.dynamicImportSettled();
    await new Promise((r) => setTimeout(r, 0));
  });

/** Dispatch a window 'paste' carrying one image item (jsdom's ClipboardEvent has no items, so attach). */
function pasteImage(html = "", text = "") {
  const file = new File(["x"], "p.png", { type: "image/png" });
  const e = new Event("paste") as Event & { clipboardData: unknown };
  e.clipboardData = {
    items: [{ type: "image/png", getAsFile: () => file }],
    getData: (type: string) => (type === "text/html" ? html : text),
  };
  act(() => {
    window.dispatchEvent(e);
  });
}

/** Dispatch a window 'paste' carrying plain text (no image item). */
function pasteText(text: string) {
  const e = new Event("paste") as Event & { clipboardData: unknown };
  e.clipboardData = { items: [], getData: (t: string) => (t === "text/plain" ? text : "") };
  act(() => {
    window.dispatchEvent(e);
  });
}

function setup(enabled: boolean, handle: Partial<MindMapHandle> = {}) {
  const showHint = vi.fn();
  const mapRef = { current: handle as MindMapHandle } as RefObject<MindMapHandle | null>;
  renderHook(() => useClipboardImagePaste(enabled, mapRef, showHint));
  return { showHint };
}

beforeEach(() => {
  image.fileToMapImage.mockReset().mockResolvedValue({ url: "data:image/png;base64,AA==" });
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  document.body.innerHTML = "";
});
afterEach(() => vi.restoreAllMocks());

describe("useClipboardImagePaste", () => {
  it("pastes a clipboard image onto the selected topic", async () => {
    const setSelectedImage = vi.fn(() => true);
    const { showHint } = setup(true, { setSelectedImage });
    pasteImage();
    await flush();
    expect(image.fileToMapImage).toHaveBeenCalledOnce();
    expect(setSelectedImage).toHaveBeenCalledWith({ url: "data:image/png;base64,AA==" });
    expect(showHint).toHaveBeenCalledWith("Image pasted onto the selected topic.");
  });

  it("takes a picture pasted while the topic is being named, and leaves text to the editor", async () => {
    const setSelectedImage = vi.fn(() => true);
    const addSubtreeToSelected = vi.fn(() => true);
    setup(true, { setSelectedImage, addSubtreeToSelected });
    document.body.innerHTML =
      '<div class="react-flow__node"><span contenteditable="true" tabindex="0"></span></div>';
    const editor = document.querySelector("span") as HTMLElement;
    editor.focus();
    const paste = (items: unknown[], text: string) => {
      const e = new Event("paste", { bubbles: true, cancelable: true });
      const getData = (type: string) => (type === "text/plain" ? text : "");
      Object.assign(e, { clipboardData: { items, getData } });
      act(() => void editor.dispatchEvent(e));
      return e.defaultPrevented;
    };
    const file = new File(["x"], "p.png", { type: "image/png" });
    expect(paste([{ type: "image/png", getAsFile: () => file }], "")).toBe(true);
    expect(paste([], "words")).toBe(false);
    await flush();
    expect(setSelectedImage).toHaveBeenCalledOnce();
    expect(addSubtreeToSelected).not.toHaveBeenCalled();
  });

  it("hints to select a topic first when nothing is selected", async () => {
    const { showHint } = setup(true, { setSelectedImage: () => false });
    pasteImage();
    await flush();
    expect(showHint).toHaveBeenCalledWith("Select a topic first, then paste an image.");
  });

  it("takes the words when they come with a picture of them, as from Excel", async () => {
    const setSelectedImage = vi.fn(() => true);
    const addSubtreeToSelected = vi.fn((_nodes: unknown) => true);
    setup(true, { setSelectedImage, addSubtreeToSelected });
    pasteImage("<table><tr><td>Buy</td></tr><tr><td>Sell</td></tr></table>", "Buy\nSell");
    await flush();
    expect(addSubtreeToSelected.mock.calls[0][0]).toHaveLength(2);
    expect(setSelectedImage).not.toHaveBeenCalled();
    pasteImage('<img src="https://example.com/a.png">');
    await flush();
    expect(setSelectedImage).toHaveBeenCalledOnce();
  });

  it("does nothing while focus is in a text field", async () => {
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    const setSelectedImage = vi.fn(() => true);
    setup(true, { setSelectedImage });
    pasteImage();
    await flush();
    expect(image.fileToMapImage).not.toHaveBeenCalled();
    expect(setSelectedImage).not.toHaveBeenCalled();
  });

  it("attaches no listener when disabled", async () => {
    const setSelectedImage = vi.fn(() => true);
    setup(false, { setSelectedImage });
    pasteImage();
    await flush();
    expect(image.fileToMapImage).not.toHaveBeenCalled();
  });

  it("routes pasted text into topics under the selection (no dialog) — item 13", async () => {
    const addSubtreeToSelected = vi.fn((_nodes: unknown) => true);
    const { showHint } = setup(true, { addSubtreeToSelected });
    pasteText("Parent\n\tChild A\n\tChild B");
    await flush();
    // parsePaste turns the outline into a forest; the hook grafts it under the selection.
    expect(addSubtreeToSelected).toHaveBeenCalledOnce();
    const forest = addSubtreeToSelected.mock.calls[0][0] as unknown as { topic: string }[];
    expect(forest[0].topic).toBe("Parent");
    expect(showHint).toHaveBeenCalledWith("Pasted 3 topics under the selection.");
  });

  it("turns a single pasted URL into one linked topic", async () => {
    const addSubtreeToSelected = vi.fn((_nodes: unknown) => true);
    setup(true, { addSubtreeToSelected });
    pasteText("https://example.com/blog/my-great-post");
    await flush();
    const forest = addSubtreeToSelected.mock.calls[0][0] as unknown as {
      topic: string;
      hyperlink?: string;
    }[];
    expect(forest).toHaveLength(1);
    expect(forest[0].hyperlink).toBe("https://example.com/blog/my-great-post");
  });

  it("hints to select a topic first when text paste has no selection", async () => {
    const { showHint } = setup(true, { addSubtreeToSelected: (_nodes: unknown) => false });
    pasteText("Some topic");
    await flush();
    expect(showHint).toHaveBeenCalledWith(
      "Select a topic first to paste text under it (or use Paste text → topics).",
    );
  });

  it("ignores empty/whitespace text (nothing pasted)", async () => {
    const addSubtreeToSelected = vi.fn((_nodes: unknown) => true);
    setup(true, { addSubtreeToSelected });
    pasteText("   \n  ");
    await flush();
    expect(addSubtreeToSelected).not.toHaveBeenCalled();
  });

  it("adds nothing to the map behind a modal", () => {
    const addSubtreeToSelected = vi.fn(() => true);
    setup(true, { addSubtreeToSelected });
    document.body.insertAdjacentHTML("beforeend", '<div aria-modal="true"></div>');
    pasteText("x");
    document.body.lastElementChild?.remove();
    expect(addSubtreeToSelected).not.toHaveBeenCalled();
  });
});
