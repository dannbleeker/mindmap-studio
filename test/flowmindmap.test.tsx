// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type RefObject, createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MindMap } from "../src/mindmap";
import { FlowMindMap } from "../src/mindmap/FlowMindMap";
import type { MindMapHandle } from "../src/mindmap/contract";
import { findAnyNode, setNodePos } from "../src/mindmap/flow/ops";
import { themeById } from "../src/mindmap/theme";
import type { MindMapDoc } from "../src/model/types";
import { todayISO } from "../src/taskDate";

const noop = () => {};

// FlowMindMap — the React Flow canvas. Most of its body is the imperative MindMapHandle (the app's
// contract surface) plus apply/sync/undo-redo/keyboard, which run when CALLED via the ref; the rest
// (context menu, node/pane handlers, popover, inline editing) needs React Flow to actually render
// nodes + route pointer events — which it only does with a real viewport. The shim below gives it
// one in jsdom (the documented RF test mock), scoped to this file (vitest isolates each file's env).

class FiringResizeObserver {
  private cb: ResizeObserverCallback;
  constructor(cb: ResizeObserverCallback) {
    this.cb = cb;
  }
  observe(target: Element) {
    const contentRect = {
      width: 1000,
      height: 800,
      top: 0,
      left: 0,
      right: 1000,
      bottom: 800,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    };
    this.cb([{ target, contentRect } as ResizeObserverEntry], this as unknown as ResizeObserver);
  }
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = FiringResizeObserver as unknown as typeof ResizeObserver;

class DOMMatrixReadOnlyStub {
  m22: number;
  constructor(transform?: string) {
    const m = transform?.match(/scale\(([0-9.]+)\)/);
    this.m22 = m ? Number(m[1]) : 1;
  }
}
(globalThis as unknown as { DOMMatrixReadOnly: unknown }).DOMMatrixReadOnly = DOMMatrixReadOnlyStub;

const FULL_RECT = {
  x: 0,
  y: 0,
  width: 1000,
  height: 800,
  top: 0,
  left: 0,
  right: 1000,
  bottom: 800,
  toJSON: () => ({}),
};
Object.defineProperty(HTMLElement.prototype, "getBoundingClientRect", {
  configurable: true,
  value: () => FULL_RECT,
});
Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
  configurable: true,
  get: () => 1000,
});
Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
  configurable: true,
  get: () => 800,
});
if (typeof SVGElement !== "undefined") {
  Object.defineProperty(SVGElement.prototype, "getBBox", {
    configurable: true,
    value: () => ({ x: 0, y: 0, width: 100, height: 100 }),
  });
}

// Each render gets a unique doc id: FlowMindMap keys its inner tree on doc.id.
let seq = 0;
const baseDoc = (id = `m${++seq}`): MindMapDoc => ({
  schemaVersion: 1,
  id,
  title: "Map",
  root: {
    id: "root",
    topic: "Root",
    children: [
      { id: "a", topic: "Alpha", children: [{ id: "a1", topic: "Alpha 1", children: [] }] },
      { id: "b", topic: "Beta", children: [] },
    ],
  },
});

// Always return void from the act callback: some handle methods (fit → fitView) return a Promise,
// and letting that escape into act() turns it async-without-await and corrupts the act scope.
const run = (fn: () => unknown) => {
  act(() => {
    fn();
  });
};

function mount(
  doc: MindMapDoc = baseDoc(),
  over: Partial<React.ComponentProps<typeof FlowMindMap>> = {},
) {
  const onChange = vi.fn();
  const onSelect = vi.fn();
  const onMapLink = vi.fn();
  const onDelete = vi.fn();
  const ref = createRef<MindMapHandle>() as RefObject<MindMapHandle | null>;
  const utils = render(
    <FlowMindMap
      doc={doc}
      onChange={onChange}
      onSelect={onSelect}
      onMapLink={onMapLink}
      onDelete={onDelete}
      ref={ref}
      {...over}
    />,
  );
  if (!ref.current) throw new Error("FlowMindMap did not expose its imperative handle");
  return { ...utils, ref, onChange, onSelect, onMapLink, onDelete, h: ref.current };
}

const nodeEl = (container: HTMLElement, id: string): Element => {
  const el = container.querySelector(`.react-flow__node[data-id="${id}"]`);
  if (!el) throw new Error(`node ${id} not rendered`);
  return el;
};
const openMenu = () => document.querySelector("[data-mm-menu]") as HTMLElement | null;

describe("FlowMindMap canvas", () => {
  beforeEach(() => {
    vi.spyOn(window, "prompt").mockReturnValue("Label");
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.spyOn(window, "open").mockReturnValue(null);
  });
  afterEach(() => vi.restoreAllMocks());

  it("mounts and exposes the imperative handle", () => {
    const { h } = mount();
    expect(typeof h.exportSvg).toBe("function");
    expect(typeof h.focusNode).toBe("function");
  });

  it("renders a topic at its per-topic wrap width, else the 320 cap (canvas==export)", () => {
    // Regression: a flat `maxWidth: 320` used to override the per-topic width spread in from `box`, so the
    // canvas rendered full-width while layout.ts + the SVG export wrapped to the set width. Guard the fix.
    const doc = baseDoc();
    doc.root.children[0].style = { maxWidth: "160px" }; // Alpha: Narrow
    const { container } = mount(doc);
    const maxWidths = (id: string) =>
      [...nodeEl(container, id).querySelectorAll("*")]
        .map((e) => (e as HTMLElement).style.maxWidth)
        .filter(Boolean);
    expect(maxWidths("a")).toContain("160px"); // Alpha honours its wrap width
    expect(maxWidths("b")).toContain("320px"); // Beta (no width set) → the hard cap
    expect(maxWidths("b")).not.toContain("160px");
  });

  it("runs the selection-free handle actions, mutating the doc via onChange", () => {
    const { h, onChange } = mount();
    run(() => h.setAllExpanded(false));
    run(() => h.setAllExpanded(true));
    run(() => h.setBackground("#fef9c3"));
    run(() => h.setBackgroundImage("data:image/png;base64,AAAA"));
    run(() => h.setLineJumps(true));
    run(() => h.renameMap("Renamed map"));
    run(() => h.setRules([{ id: "r1", kind: "completed", style: { background: "#dcfce7" } }]));
    run(() => h.addStickyNote());
    run(() => h.quickAdd("Quick capture"));
    run(() => h.setFreeform(true));
    run(() => h.setFreeform(false));
    run(() => h.setBackdrop("onion"));
    run(() => h.setBackdropRings(1));
    run(() => h.setBackdropColor("#3b82c4"));
    run(() => h.clearBackdrop());
    run(() => h.fit());
    expect(onChange).toHaveBeenCalled();

    const blob = h.exportSvg();
    expect(blob).toBeInstanceOf(Blob);
    let count: number | null = 0;
    run(() => {
      count = h.replaceTopics("Alpha", "Omega");
    });
    expect(count).toBeGreaterThanOrEqual(1);
  });

  it("reports the selected topic again after replacing in its note", () => {
    const { h, onSelect } = mount();
    run(() => h.focusNode("a"));
    run(() => h.setNote("a", "alpha note"));
    onSelect.mockClear();
    run(() => h.replaceTopics("alpha", "omega", { topics: false, notes: true }));
    expect(onSelect.mock.lastCall?.[0]).toMatchObject({ id: "a", note: "omega note" });
  });

  it("focuses a node and applies the selection-dependent handle actions to it", () => {
    const { h, onSelect, onChange } = mount();
    run(() => h.focusNode("a"));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }));

    run(() => h.setNote("a", "hello"));
    expect(onChange.mock.lastCall?.[0].root.children[0].note).toBe("hello");

    run(() => h.setSelectedImage({ url: "data:image/png;base64,AAAA" }));
    run(() => h.toggleSelectedIcon("⭐"));
    run(() => h.setSelectedStyle({ shape: "diamond" }));
    run(() => h.setSelectedHyperlink("https://example.com"));
    run(() => h.addSelectedHyperlink("https://extra.example.com"));
    run(() => h.setSelectedTags(["tag"]));
    run(() => h.setSelectedProgress(0.5));
    run(() => h.setSelectedDue("2026-06-20"));
    run(() => h.setSelectedStart("2026-06-19"));
    run(() => h.setSelectedPriority(1));
    run(() =>
      h.addSelectedAttachment({ name: "f.txt", dataUrl: "data:text/plain;base64,AA", size: 3 }),
    );
    run(() => h.removeSelectedAttachment(0));
    run(() => h.removeSelectedHyperlink(0));
    run(() => h.addSubtreeToSelected([{ id: "x", topic: "Grafted", children: [] }]));
    run(() => h.setSelectedRollup("m99"));
    run(() => h.groupBranch("a"));
    run(() => h.groupSummary("a"));
    expect(onChange).toHaveBeenCalled();
  });

  it("drives keyboard tree-building and undo / redo", () => {
    const { h, onChange } = mount();
    run(() => h.focusNode("a"));
    onChange.mockClear();
    run(() => fireEvent.keyDown(document, { key: "Enter" })); // add sibling
    run(() => fireEvent.keyDown(document, { key: "Tab" })); // add child
    run(() => fireEvent.keyDown(document, { key: "Tab", shiftKey: true })); // outdent
    run(() => fireEvent.keyDown(document, { key: "F2" })); // begin edit
    run(() => h.focusNode("b"));
    run(() => fireEvent.keyDown(document, { key: "Delete" })); // delete
    expect(onChange).toHaveBeenCalled();
    // Undo/redo work regardless of selection.
    run(() => fireEvent.keyDown(document, { key: "z", ctrlKey: true }));
    run(() => fireEvent.keyDown(document, { key: "z", ctrlKey: true, shiftKey: true }));
    run(() => fireEvent.keyDown(document, { key: "y", ctrlKey: true }));
  });

  it("keyboard branch clipboard: copy, duplicate-as-sibling, and paste under the selection", () => {
    localStorage.removeItem("mindmap-branch-clipboard");
    const { h, onChange } = mount(); // root > [a (> a1), b]
    run(() => h.focusNode("a"));
    // Ctrl+C copies the "a" branch to the clipboard.
    run(() => fireEvent.keyDown(document, { key: "c", ctrlKey: true }));
    expect(localStorage.getItem("mindmap-branch-clipboard")).toContain("Alpha");
    // Ctrl+D duplicates "a" as a sibling → root grows from 2 children to 3.
    onChange.mockClear();
    run(() => fireEvent.keyDown(document, { key: "d", ctrlKey: true }));
    expect((onChange.mock.calls.at(-1)?.[0] as MindMapDoc).root.children).toHaveLength(3);
    // Ctrl+Shift+V pastes the copied branch UNDER the selection → "a" gains a child (a1 + paste).
    run(() => h.focusNode("a"));
    onChange.mockClear();
    run(() => fireEvent.keyDown(document, { key: "v", ctrlKey: true, shiftKey: true }));
    const a = (onChange.mock.calls.at(-1)?.[0] as MindMapDoc).root.children.find(
      (n) => n.id === "a",
    );
    expect(a?.children.length).toBeGreaterThanOrEqual(2);
  });

  it("quickAdd splits a pasted multi-line outline into a subtree (burst capture)", () => {
    const { h, onChange } = mount(); // root > [a (> a1), b]
    run(() => h.focusNode("a"));
    onChange.mockClear();
    run(() => h.quickAdd("Parent\n  Child 1\n  Child 2"));
    const a = (onChange.mock.calls.at(-1)?.[0] as MindMapDoc).root.children.find(
      (n) => n.id === "a",
    );
    const parent = a?.children.find((n) => n.topic === "Parent");
    expect(parent?.children.map((c) => c.topic)).toEqual(["Child 1", "Child 2"]);
  });

  it("quickAdd keeps a single line verbatim (no markdown-marker stripping)", () => {
    const { h, onChange } = mount();
    run(() => h.focusNode("a"));
    onChange.mockClear();
    // A lone topic that begins with a list/heading marker must NOT be reinterpreted as an outline.
    run(() => h.quickAdd("1. Introduction"));
    const a = (onChange.mock.calls.at(-1)?.[0] as MindMapDoc).root.children.find(
      (n) => n.id === "a",
    );
    expect(a?.children.at(-1)?.topic).toBe("1. Introduction");
  });

  it("addFloatingTopic files inbox text as a detached floating topic", () => {
    const { h, onChange } = mount();
    onChange.mockClear();
    run(() => h.addFloatingTopic("  Filed from inbox  "));
    const doc = onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    expect(doc.floatingTopics?.map((f) => f.topic)).toContain("Filed from inbox"); // trimmed
  });

  it("addFloatingTopic ignores a blank capture", () => {
    const { h, onChange } = mount();
    onChange.mockClear();
    run(() => h.addFloatingTopic("   "));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("hovers a collapsed +N toggle to peek the first hidden child titles (Phase 10)", () => {
    const collapsedDoc: MindMapDoc = {
      schemaVersion: 1,
      id: "peek",
      title: "T",
      root: {
        id: "root",
        topic: "R",
        children: [
          {
            id: "a",
            topic: "A",
            collapsed: true,
            children: [
              { id: "a1", topic: "First child", children: [] },
              { id: "a2", topic: "Second child", children: [] },
            ],
          },
        ],
      },
    };
    const { container } = mount(collapsedDoc);
    const toggle = within(nodeEl(container, "a") as HTMLElement).getByTitle("Expand");
    run(() => fireEvent.mouseEnter(toggle));
    expect(screen.getByText("First child")).toBeTruthy();
    expect(screen.getByText("Second child")).toBeTruthy();
    run(() => fireEvent.mouseLeave(toggle));
    expect(screen.queryByText("First child")).toBeNull(); // peek dismissed on leave
  });

  it("right-clicks the empty pane → a canvas menu (add topic / fit / reset zoom)", () => {
    localStorage.removeItem("mindmap-branch-clipboard");
    const { container, onChange } = mount();
    const pane = container.querySelector(".react-flow__pane") as HTMLElement;
    run(() => fireEvent.contextMenu(pane));
    const menu = openMenu() as HTMLElement;
    expect(menu).toBeTruthy();
    expect(within(menu).getByText("Add topic here")).toBeTruthy();
    expect(within(menu).getByText("Fit to view")).toBeTruthy();
    expect(within(menu).getByText("Reset zoom (100%)")).toBeTruthy();
    expect(within(menu).queryByText("Paste branch here")).toBeNull(); // empty clipboard → hidden
    run(() => fireEvent.click(within(menu).getByText("Add topic here")));
    expect(onChange).toHaveBeenCalled(); // a floating topic was added
  });

  it("the pane menu pastes a copied branch as a floating topic", () => {
    const { container, h, onChange } = mount();
    run(() => h.focusNode("a"));
    run(() => fireEvent.keyDown(document, { key: "c", ctrlKey: true })); // copy "a" → clipboard
    const pane = container.querySelector(".react-flow__pane") as HTMLElement;
    run(() => fireEvent.contextMenu(pane));
    const menu = openMenu() as HTMLElement;
    onChange.mockClear();
    run(() => fireEvent.click(within(menu).getByText("Paste branch here")));
    const doc = onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    expect(doc.floatingTopics?.length ?? 0).toBeGreaterThanOrEqual(1); // pasted as a floating topic
  });

  it("the status-bar zoom % opens the zoom menu (replaces the +/−/fit stack and minimap button)", () => {
    const { h } = mount();
    // No React Flow controls stack and no standalone minimap button any more.
    expect(document.querySelector(".react-flow__controls")).toBeNull();
    expect(screen.queryByText(/Minimap/)).toBeNull();
    const openZoomMenu = () =>
      run(() => fireEvent.click(screen.getByRole("button", { name: /zoom and minimap options/ })));
    openZoomMenu();
    // Nothing selected → no "fit the selection" row.
    expect(screen.queryByRole("menuitem", { name: /fit the selection/ })).toBeNull();
    run(() => fireEvent.click(screen.getByRole("menuitem", { name: /Zoom in/ }))); // stays open
    run(() => fireEvent.click(screen.getByRole("menuitem", { name: /Zoom out/ })));
    run(() => fireEvent.click(screen.getByRole("menuitem", { name: /Reset zoom/ }))); // closes
    openZoomMenu();
    run(() => fireEvent.click(screen.getByRole("menuitem", { name: /Fit map to screen/ })));
    run(() => h.focusNode("a"));
    openZoomMenu();
    run(() => fireEvent.click(screen.getByRole("menuitem", { name: /fit the selection/ })));
  });

  it("Ctrl+Enter adds a child of the selected node (plain Enter still adds a sibling)", () => {
    const { h, onChange } = mount();
    run(() => h.focusNode("a")); // "a" starts with one child (a1)
    onChange.mockClear();
    run(() => fireEvent.keyDown(document, { key: "Enter", ctrlKey: true }));
    const doc = onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    expect(doc.root.children.find((n) => n.id === "a")?.children).toHaveLength(2);
  });

  it("type-to-edit: typing a printable char on a selected node enters edit seeded with that char", () => {
    const { container, h } = mount();
    run(() => h.focusNode("a"));
    run(() => fireEvent.keyDown(document, { key: "X" }));
    const editable = container.querySelector('[contenteditable="true"]');
    expect(editable).toBeTruthy();
    expect(editable?.textContent).toBe("X"); // seeded with the typed char, not the old topic
  });

  it("type-to-edit ignores modified keys (Ctrl/Cmd shortcuts don't open the editor)", () => {
    const { container, h } = mount();
    run(() => h.focusNode("a"));
    run(() => fireEvent.keyDown(document, { key: "b", ctrlKey: true })); // a shortcut, not an edit
    expect(container.querySelector('[contenteditable="true"]')).toBeNull();
  });

  it("slash menu: typing / opens the command menu; Enter runs a command and preserves the topic", () => {
    const { container, h, onChange } = mount();
    run(() => h.focusNode("b")); // Beta, no children
    // Type-to-edit with "/" seeds the editor and opens the slash menu (all commands, index 0 = child).
    run(() => fireEvent.keyDown(document, { key: "/" }));
    const editable = container.querySelector('[contenteditable="true"]') as HTMLElement;
    expect(editable).toBeTruthy();
    expect(screen.getByRole("button", { name: /Add child topic/ })).toBeTruthy();
    onChange.mockClear();
    // Enter selects the highlighted command (Add child topic).
    run(() => fireEvent.keyDown(editable, { key: "Enter" }));
    const doc = onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    const b = doc.root.children.find((n) => n.id === "b");
    expect(b?.children).toHaveLength(1); // a child was added under Beta
    expect(b?.topic).toBe("Beta"); // the "/query" buffer was discarded — the real topic stands
  });

  it("slash menu: filtering to a command and Enter applies its effect (Due today)", () => {
    const { container, h, onChange } = mount();
    run(() => h.focusNode("b"));
    run(() => fireEvent.keyDown(document, { key: "/" }));
    const editable = container.querySelector('[contenteditable="true"]') as HTMLElement;
    // Narrow to the Due-today command by setting the editor text + firing input.
    editable.textContent = "/due";
    run(() => fireEvent.input(editable));
    expect(screen.getByRole("button", { name: /Due today/ })).toBeTruthy();
    onChange.mockClear();
    run(() => fireEvent.keyDown(editable, { key: "Enter" }));
    const doc = onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    const b = doc.root.children.find((n) => n.id === "b");
    expect(b?.task?.due).toBeTruthy(); // a due date was stamped
  });

  // Set the editor text and drop the caret at its end (mirrors the user having just typed it).
  const typeInEditor = (editable: HTMLElement, text: string) => {
    editable.textContent = text;
    const range = document.createRange();
    range.selectNodeContents(editable);
    range.collapse(false); // caret to the end
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    run(() => fireEvent.input(editable));
  };

  it("link autocomplete: typing [[ opens a topic picker; selecting inserts the name + attaches the link", () => {
    const { container, h, onChange } = mount(); // root > [a "Alpha" (→ a1 "Alpha 1"), b "Beta"]
    run(() => h.focusNode("b"));
    run(() => fireEvent.keyDown(document, { key: "F2" })); // enter edit on Beta
    const editable = container.querySelector('[contenteditable="true"]') as HTMLElement;
    // Author a wiki link.
    typeInEditor(editable, "[[Al");
    // Both "Alpha" and "Alpha 1" match "Al"; the menu is open with ≥2 candidates.
    expect(container.querySelectorAll(".mm-slash-item").length).toBeGreaterThanOrEqual(2);
    onChange.mockClear();
    run(() => fireEvent.keyDown(editable, { key: "Enter" })); // pick the first (Alpha, id "a")
    expect(editable.textContent).toBe("Alpha"); // the "[[Al" token was replaced by the topic name
    const doc = onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    expect(doc.root.children.find((n) => n.id === "b")?.hyperlink).toBe("#node=a"); // linked to Alpha
  });

  it("link autocomplete: undoing the pick takes the link back, and so does Escape", () => {
    const onHistory = vi.fn();
    const { container, h, onChange } = mount(baseDoc(), { onHistory });
    const link = () => findAnyNode(onChange.mock.calls.at(-1)?.[0] as MindMapDoc, "b")?.hyperlink;
    run(() => h.focusNode("b"));
    run(() => fireEvent.keyDown(document, { key: "F2" }));
    const editable = container.querySelector('[contenteditable="true"]') as HTMLElement;
    typeInEditor(editable, "[[Al");
    run(() => fireEvent.keyDown(editable, { key: "Enter" }));
    expect(link()).toBe("#node=a");
    run(() => fireEvent.keyDown(editable, { key: "z", ctrlKey: true }));
    expect(link()).toBeUndefined();
    expect(editable.textContent).toBe("[[Al");
    expect(onHistory).toHaveBeenLastCalledWith(false, false);
    run(() => fireEvent.keyDown(editable, { key: "y", ctrlKey: true }));
    expect(link()).toBe("#node=a");
    const later = Date.now() + 5000; // however long it takes
    vi.spyOn(Date, "now").mockReturnValue(later);
    run(() => fireEvent.keyDown(editable, { key: "Escape" }));
    vi.mocked(Date.now).mockRestore();
    expect(link()).toBeUndefined();
    expect(onHistory).toHaveBeenLastCalledWith(false, false);
  });

  it("link autocomplete: a second link on the same node lands in the extras (hyperlinks[])", () => {
    const { container, h, onChange } = mount();
    // b already has a primary link, so the autocomplete should add to the extras.
    run(() => h.focusNode("b"));
    run(() => fireEvent.keyDown(document, { key: "F2" }));
    const editable = container.querySelector('[contenteditable="true"]') as HTMLElement;
    typeInEditor(editable, "[[Alpha");
    run(() => fireEvent.keyDown(editable, { key: "Enter" })); // → primary #node=a
    // Author another link to "Alpha 1".
    typeInEditor(editable, "[[Alpha 1");
    onChange.mockClear();
    run(() => fireEvent.keyDown(editable, { key: "Enter" }));
    const b = (onChange.mock.calls.at(-1)?.[0] as MindMapDoc).root.children.find(
      (n) => n.id === "b",
    );
    expect(b?.hyperlink).toBe("#node=a"); // primary unchanged
    expect(b?.hyperlinks).toEqual(["#node=a1"]); // the second link is an extra
  });

  it("link autocomplete: Escape dismisses the picker and stays closed until the text changes", () => {
    const { container, h } = mount();
    run(() => h.focusNode("b"));
    run(() => fireEvent.keyDown(document, { key: "F2" }));
    const editable = container.querySelector('[contenteditable="true"]') as HTMLElement;
    typeInEditor(editable, "[[Al");
    expect(container.querySelectorAll(".mm-slash-item").length).toBeGreaterThanOrEqual(2);
    // Escape closes it — and the keyup re-sync must NOT reopen it (the bug this guards).
    run(() => fireEvent.keyDown(editable, { key: "Escape" }));
    run(() => fireEvent.keyUp(editable, { key: "Escape" }));
    expect(container.querySelectorAll(".mm-slash-item").length).toBe(0);
    // Typing more re-opens it (the dismissal only holds for the exact dismissed text).
    typeInEditor(editable, "[[Alp");
    expect(container.querySelectorAll(".mm-slash-item").length).toBeGreaterThanOrEqual(1);
  });

  it("slash menu: Escape dismisses it and it stays closed on keyup", () => {
    const { container, h } = mount();
    run(() => h.focusNode("b"));
    run(() => fireEvent.keyDown(document, { key: "/" })); // seeds "/", opens the menu
    const editable = container.querySelector('[contenteditable="true"]') as HTMLElement;
    expect(container.querySelectorAll(".mm-slash-item").length).toBeGreaterThanOrEqual(1);
    run(() => fireEvent.keyDown(editable, { key: "Escape" }));
    run(() => fireEvent.keyUp(editable, { key: "Escape" }));
    expect(container.querySelectorAll(".mm-slash-item").length).toBe(0);
  });

  it("link autocomplete preserves rich formatting in the topic (splices only the token)", () => {
    const { container, h, onChange } = mount();
    run(() => h.focusNode("b"));
    run(() => fireEvent.keyDown(document, { key: "F2" }));
    const editable = container.querySelector('[contenteditable="true"]') as HTMLElement;
    // A formatted buffer: bold "Beta" then a wiki token typed after it.
    editable.innerHTML = "<b>Beta</b> [[Al";
    const range = document.createRange();
    range.selectNodeContents(editable);
    range.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    run(() => fireEvent.input(editable));
    onChange.mockClear();
    run(() => fireEvent.keyDown(editable, { key: "Enter" })); // pick "Alpha"
    // The bold run survives; only the "[[Al" token became "Alpha".
    expect(editable.querySelector("b")?.textContent).toBe("Beta");
    expect(editable.textContent).toBe("Beta Alpha");
    const doc = onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    expect(doc.root.children.find((n) => n.id === "b")?.hyperlink).toBe("#node=a");
  });

  it("Delete removes a node with children immediately (no modal) + reports it for the undo toast (#9)", () => {
    const { h, onChange, onDelete } = mount();
    run(() => h.focusNode("a")); // "a" (Alpha) has child a1
    onChange.mockClear();
    run(() => fireEvent.keyDown(document, { key: "Delete" }));
    expect(window.confirm).not.toHaveBeenCalled(); // no blocking modal anymore
    const doc = onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    expect(doc.root.children.find((n) => n.id === "a")).toBeUndefined();
    // topic + descendant count flow up so App can show "… deleted — Undo".
    expect(onDelete).toHaveBeenCalledWith("“Alpha”", 1);
  });

  it("Delete on a childless node deletes immediately and reports it (#9)", () => {
    const { h, onChange, onDelete } = mount();
    run(() => h.focusNode("b")); // "b" (Beta) has no children
    onChange.mockClear();
    run(() => fireEvent.keyDown(document, { key: "Delete" }));
    expect(window.confirm).not.toHaveBeenCalled();
    const doc = onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    expect(doc.root.children.find((n) => n.id === "b")).toBeUndefined();
    expect(onDelete).toHaveBeenCalledWith("“Beta”", 0);
  });

  it("counts the sub-topics that went with several topics", () => {
    const { h, onDelete, container } = mount();
    run(() => h.focusNode("a"));
    run(() => fireEvent.keyDown(document, { key: "Control", code: "ControlLeft", ctrlKey: true }));
    run(() => fireEvent.click(nodeEl(container, "b"), { ctrlKey: true }));
    run(() => fireEvent.keyDown(document, { key: "Delete" }));
    expect(onDelete).toHaveBeenCalledWith("2 topics", 1);
  });

  it("deleting the central root is refused with a hint, not a silent no-op", () => {
    const onHint = vi.fn();
    const { h, onChange, onDelete } = mount(baseDoc(), { onHint });
    run(() => h.focusNode("root"));
    onChange.mockClear();
    run(() => fireEvent.keyDown(document, { key: "Delete" }));
    expect(onChange).not.toHaveBeenCalled(); // root not deleted
    expect(onDelete).not.toHaveBeenCalled();
    expect(onHint).toHaveBeenCalledWith(expect.stringMatching(/central topic/i));
  });

  it("undo restores the selection STATE (not just the callback) so the next keystroke targets it", () => {
    const { h, onChange, onSelect } = mount();
    run(() => h.focusNode("b")); // Beta (a leaf) selected
    run(() => fireEvent.keyDown(document, { key: "Delete" })); // delete b; anchor moves to a sibling
    expect(
      (onChange.mock.calls.at(-1)?.[0] as MindMapDoc).root.children.find((n) => n.id === "b"),
    ).toBeUndefined();
    onSelect.mockClear();
    run(() => fireEvent.keyDown(document, { key: "z", ctrlKey: true })); // undo → b back + reselected
    expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ id: "b" }));
    // The React selection state — not just onSelect — must point at b: a Tab now adds a child to b.
    run(() => fireEvent.keyDown(document, { key: "Tab" }));
    const b = (onChange.mock.calls.at(-1)?.[0] as MindMapDoc).root.children.find(
      (n) => n.id === "b",
    );
    expect(b?.children).toHaveLength(1); // landed under the restored node, not a stale anchor
  });

  it("Escape on a brand-new empty topic discards it instead of leaving a blank node", () => {
    const { container, h, onChange } = mount();
    run(() => h.focusNode("a")); // "a" has one child (a1)
    run(() => fireEvent.keyDown(document, { key: "Tab" })); // add an empty child + enter edit
    const editable = container.querySelector('[contenteditable="true"]');
    expect(editable).toBeTruthy();
    const aKids = () =>
      (onChange.mock.calls.at(-1)?.[0] as MindMapDoc).root.children.find((n) => n.id === "a")
        ?.children.length;
    expect(aKids()).toBe(2); // a1 + the new empty node
    run(() => fireEvent.keyDown(editable as Element, { key: "Escape" })); // leave it empty
    expect(aKids()).toBe(1); // the blank node is discarded
  });

  it("Escape on a new topic with only an attachment keeps it", () => {
    const { container, h, onChange } = mount();
    run(() => h.focusNode("b"));
    run(() => fireEvent.keyDown(document, { key: "Tab" }));
    const editable = container.querySelector('[contenteditable="true"]') as Element;
    run(() =>
      h.addSelectedAttachment({ name: "x.txt", dataUrl: "data:text/plain;base64,aGk=", size: 2 }),
    );
    run(() => fireEvent.keyDown(editable, { key: "Escape" }));
    const b = (onChange.mock.calls.at(-1)?.[0] as MindMapDoc).root.children.find(
      (n) => n.id === "b",
    );
    expect(b?.children[0]?.attachments).toHaveLength(1);
  });

  it("Escape on a new topic you typed into keeps it (only an empty one is discarded)", () => {
    const { container, h, onChange } = mount();
    run(() => h.focusNode("a"));
    run(() => fireEvent.keyDown(document, { key: "Tab" })); // empty child + edit
    const editable = container.querySelector('[contenteditable="true"]') as HTMLElement;
    editable.innerHTML = "Typed"; // the live editor buffer (not yet committed to the doc)
    run(() => fireEvent.keyDown(editable, { key: "Escape" })); // Escape keeps what you typed
    const a = (onChange.mock.calls.at(-1)?.[0] as MindMapDoc).root.children.find(
      (n) => n.id === "a",
    );
    expect(a?.children).toHaveLength(2); // a1 + the kept node
    expect(a?.children.some((c) => c.topic === "Typed")).toBe(true);
  });

  it("Enter then Escape keeps the committed text and drops only the empty new sibling (no data loss)", () => {
    const { container, h, onChange } = mount();
    run(() => h.focusNode("a")); // a has [a1]
    run(() => fireEvent.keyDown(document, { key: "Tab" })); // empty child C1 + edit
    let editable = container.querySelector('[contenteditable="true"]') as HTMLElement;
    editable.innerHTML = "First"; // type into C1
    run(() => fireEvent.keyDown(editable, { key: "Enter" })); // commit C1="First", add empty sibling C2
    editable = container.querySelector('[contenteditable="true"]') as HTMLElement; // now C2's editor
    run(() => fireEvent.keyDown(editable, { key: "Escape" })); // discard the empty C2
    const a = (onChange.mock.calls.at(-1)?.[0] as MindMapDoc).root.children.find(
      (n) => n.id === "a",
    );
    expect(a?.children.some((c) => c.topic === "First")).toBe(true); // C1's text survived the discard
    expect(a?.children).toHaveLength(2); // a1 + C1 only (C2 dropped, not stranded empty)
  });

  it("drops a URL onto the canvas as a floating topic", () => {
    const { container, onChange } = mount();
    const surface = container.querySelector("#mm-canvas");
    if (!surface) throw new Error("no canvas surface");
    const dataTransfer = {
      types: ["text/uri-list"],
      getData: (t: string) => (t === "text/uri-list" ? "https://dropped.example.com" : ""),
      dropEffect: "",
    };
    run(() => {
      fireEvent.dragOver(surface, { dataTransfer });
      fireEvent.drop(surface, { dataTransfer });
    });
    expect(onChange).toHaveBeenCalled();
  });

  it("renders overlays for a doc with boundaries / summaries / callouts / backdrop in brace layout", () => {
    const richDoc: MindMapDoc = {
      schemaVersion: 1,
      id: "rich1",
      title: "Rich",
      root: {
        id: "root",
        topic: "R",
        children: [
          {
            id: "a",
            topic: "A",
            callouts: [{ id: "c1", text: "hi", dx: 10, dy: 0 }],
            children: [{ id: "a1", topic: "A1", children: [] }],
          },
          { id: "b", topic: "B", children: [] },
        ],
      },
      boundaries: [{ id: "bd1", nodeIds: ["a"], label: "Box" }],
      summaries: [{ id: "s1", nodeIds: ["a"], label: "Sum" }],
      links: [{ id: "l1", from: "a", to: "b", label: "rel" }],
      floatingTopics: [{ id: "f1", topic: "Float", children: [] }],
      backdrop: { kind: "onion", rings: 2 },
      meta: { lineJumps: true },
    };
    const { h } = mount(richDoc, { direction: "brace" });
    // Selecting a node renders the on-node quick-action popover block.
    run(() => h.focusNode("a"));
    run(() => h.fit());
    expect(h).toBeTruthy();
  });

  it("mounts through the lazy MindMap entry seam (index.tsx)", async () => {
    const ref = createRef<MindMapHandle>() as RefObject<MindMapHandle | null>;
    render(<MindMap doc={baseDoc()} ref={ref} />);
    // <MindMap> code-splits FlowMindMap behind Suspense; wait for the chunk to resolve + commit.
    await waitFor(() => expect(ref.current).toBeTruthy());
  });

  it("opens the right-click context menu and runs its actions", () => {
    const { container, onChange } = mount();
    const reopen = () => run(() => fireEvent.contextMenu(nodeEl(container, "a")));
    reopen();
    const menu = openMenu();
    expect(menu).toBeTruthy();
    // The items builder produced the full set.
    for (const label of [
      "Add child",
      "Add sibling",
      "Rename",
      "Link to…",
      "Add callout",
      "Group in boundary",
      "Summarize branch",
      "Copy branch",
      "Collapse / expand",
      "Delete",
    ]) {
      expect(within(menu as HTMLElement).getByText(label)).toBeTruthy();
    }

    const clickItem = (label: string) => {
      const m = openMenu();
      if (m) run(() => fireEvent.click(within(m).getByText(label)));
    };
    clickItem("Add callout");
    reopen();
    clickItem("Group in boundary");
    reopen();
    clickItem("Summarize branch");
    reopen();
    clickItem("Copy branch"); // → branch clipboard now has something
    reopen();
    expect(within(openMenu() as HTMLElement).getByText("Paste branch here")).toBeTruthy();
    clickItem("Paste branch here");
    reopen();
    clickItem("Add child");
    reopen();
    clickItem("Add sibling");
    reopen();
    clickItem("Collapse / expand");
    reopen();
    // Branch-layout override <select> (now one of two selects — the other is "Map side").
    run(() =>
      fireEvent.change(
        within(openMenu() as HTMLElement).getByRole("combobox", { name: /branch layout/i }),
        { target: { value: "org-down" } },
      ),
    );
    // Esc closes the menu (the close-on-Escape effect).
    reopen();
    run(() => fireEvent.keyDown(document, { key: "Escape" }));
    expect(openMenu()).toBeNull();
    // Delete last (it removes node "a").
    reopen();
    clickItem("Delete");
    expect(onChange).toHaveBeenCalled();
  });

  it("pins a main branch to a side and re-balances via the handle (Balance map)", () => {
    const { h, onChange } = mount();
    run(() => h.setNodeSide("a", "left"));
    const pinned = onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    expect(pinned.root.children.find((c) => c.id === "a")?.side).toBe("left");
    run(() => h.balanceMap());
    const balanced = onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    expect(balanced.root.children.every((c) => c.side === undefined)).toBe(true);
  });

  it("context menu exposes Add note + inline marker/priority quick-setters (#3)", () => {
    const { container, onChange } = mount();
    run(() => fireEvent.contextMenu(nodeEl(container, "a")));
    const menu = openMenu() as HTMLElement;
    expect(within(menu).getByText("Add note")).toBeTruthy();
    // Toggle a marker from the menu (stays open for multi-toggle).
    run(() => fireEvent.click(within(menu).getByRole("button", { name: /marker ⭐/ })));
    expect(onChange).toHaveBeenCalled();
    expect(openMenu()).toBeTruthy(); // not closed by a marker toggle
    // Set a priority from the menu.
    const before = onChange.mock.calls.length;
    run(() => fireEvent.click(within(menu).getByRole("button", { name: "High" })));
    expect(onChange.mock.calls.length).toBeGreaterThan(before);
  });

  it("context menu is keyboard-accessible: focus-first, roving, and arrows don't edit the tree", () => {
    const { container, onChange } = mount();
    run(() => fireEvent.contextMenu(nodeEl(container, "a")));
    const menu = openMenu() as HTMLElement;
    expect(menu).toBeTruthy();
    // The ContextMenu focuses its first item on open, so it's immediately keyboard-drivable.
    const first = within(menu).getByRole("menuitem", { name: "Add child" });
    expect(document.activeElement).toBe(first);
    // ArrowDown roves to the next item — and crucially the canvas keymap (Enter/Tab/Delete add/remove
    // nodes) is gated while a menu button is focused, so arrow-keying the menu must NOT mutate the doc.
    const before = onChange.mock.calls.length;
    run(() => fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowDown" }));
    expect(document.activeElement).toBe(
      within(menu).getByRole("menuitem", { name: "Add sibling" }),
    );
    run(() => fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowDown" }));
    run(() => fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowUp" }));
    expect(onChange.mock.calls.length).toBe(before); // no node added or removed
    // Escape closes the menu (handled by the ContextMenu primitive, not a FlowMindMap effect).
    run(() => fireEvent.keyDown(document, { key: "Escape" }));
    expect(openMenu()).toBeNull();
  });

  it("selects on node click, shows the quick-action popover, and deselects on pane click", () => {
    const { container, onSelect, onChange } = mount();
    const sel = (id: string) => run(() => fireEvent.click(nodeEl(container, id)));
    const pop = (name: string) => run(() => fireEvent.click(screen.getByRole("button", { name })));
    sel("a");
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }));
    // Popover quick actions (NodeToolbar): Collapse stays inline; Rename/Delete now live behind the
    // "More…" opener, which raises the full right-click menu at the node (C6).
    pop("Collapse / expand"); // toggleCollapse — popover stays, fires onChange
    expect(onChange).toHaveBeenCalled();
    sel("a");
    pop("More actions"); // opens the node's full context menu
    const menu = openMenu() as HTMLElement;
    expect(within(menu).getByText("Rename")).toBeTruthy();
    expect(within(menu).getByText("Delete")).toBeTruthy();
    // Escape closes the menu; a pane click then clears the selection.
    run(() => fireEvent.keyDown(document, { key: "Escape" }));
    const pane = container.querySelector(".react-flow__pane");
    if (pane) run(() => fireEvent.click(pane));
  });

  it("right-clicks a boundary overlay → recolour / shape / outline / delete menu (Phase 4)", () => {
    const doc: MindMapDoc = {
      ...baseDoc(),
      boundaries: [{ id: "bnd-1", nodeIds: ["a"], label: "Scope" }],
    };
    const { onChange } = mount(doc);
    // Re-open the overlay menu from the boundary's label button (each action closes it).
    const reopen = () => {
      run(() => fireEvent.contextMenu(screen.getByRole("button", { name: "Scope" })));
      return openMenu() as HTMLElement;
    };
    const lastBoundary = () => (onChange.mock.calls.at(-1)?.[0] as MindMapDoc).boundaries?.[0];

    let menu = reopen();
    expect(within(menu).getByText("Recolour")).toBeTruthy();
    expect(within(menu).getByText("Shape")).toBeTruthy(); // boundary-only
    expect(within(menu).getByText("Outline")).toBeTruthy(); // boundary-only

    // Recolour applies a stroke swatch…
    run(() => fireEvent.click(within(menu).getByRole("button", { name: "Colour #3f9e6e" })));
    expect(lastBoundary()?.color).toBe("#3f9e6e");
    // …Shape sets the outline shape…
    menu = reopen();
    run(() => fireEvent.click(within(menu).getByText("Square")));
    expect(lastBoundary()?.shape).toBe("rect");
    // …Outline sets the dash style…
    menu = reopen();
    run(() => fireEvent.click(within(menu).getByText("dashed")));
    expect(lastBoundary()?.dash).toBe("dashed");
    // …and Delete removes the boundary.
    menu = reopen();
    run(() => fireEvent.click(within(menu).getByText("Delete")));
    const last = onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    expect(last.boundaries ?? []).toHaveLength(0);
  });

  it("binds a roll-up source from the node context menu when libraryMaps is supplied (I11)", () => {
    const { container, onChange } = mount(baseDoc(), {
      libraryMaps: [
        { id: "src-1", title: "Source One" },
        { id: "src-2", title: "Source Two" },
      ],
    });
    run(() => fireEvent.contextMenu(nodeEl(container, "a")));
    const menu = openMenu() as HTMLElement;
    const select = within(menu).getByRole("combobox", { name: "Bind roll-up source" });
    run(() => fireEvent.change(select, { target: { value: "src-2" } }));
    const last = onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    const a = last.root.children.find((c) => c.id === "a");
    expect(a?.rollup).toBe("src-2");
  });

  it("reveals the on-node ＋ add affordances on hover (#1) and wires them to add child/sibling", () => {
    const { container, onChange } = mount();
    // Nothing hovered or selected → no ＋.
    expect(screen.queryByRole("button", { name: /Add child/ })).toBeNull();
    // Hovering a node reveals the ＋ child / ＋ sibling affordances (re-homed off the popover).
    const inner = nodeEl(container, "b").firstElementChild as HTMLElement;
    run(() => fireEvent.pointerOver(inner, { pointerType: "mouse" }));
    const addChildBtn = screen.getByRole("button", { name: /Add child/ });
    expect(screen.getByRole("button", { name: /Add sibling/ })).toBeTruthy();
    // Clicking ＋ adds a child and drops straight into editing it.
    run(() => fireEvent.click(addChildBtn));
    expect(onChange).toHaveBeenCalled();
    expect(container.querySelector('[contenteditable="true"]')).toBeTruthy();
  });

  it("a touch doesn't count as hover — no sticky ＋ / edit hint after a tap", () => {
    const { container } = mount();
    const inner = nodeEl(container, "b").firstElementChild as HTMLElement;
    run(() => fireEvent.pointerOver(inner, { pointerType: "touch" }));
    expect(screen.queryByRole("button", { name: /Add child/ })).toBeNull();
    expect(container.querySelector(".mm-node-hint")).toBeNull();
  });

  it("the action bar carries touch-only Add child / Add sibling (no sibling on the root)", () => {
    const { container, onChange } = mount();
    run(() => fireEvent.click(nodeEl(container, "b")));
    const bar = (name: RegExp) =>
      screen.getAllByRole("button", { name }).find((b) => b.classList.contains("mm-pop-touch"));
    expect(bar(/Add sibling/)).toBeTruthy();
    const child = bar(/Add child/);
    expect(child).toBeTruthy();
    run(() => fireEvent.click(child as HTMLElement));
    expect(onChange).toHaveBeenCalled();
    expect(container.querySelector('[contenteditable="true"]')).toBeTruthy();
  });

  it("read-only mode blocks every edit but still folds branches", () => {
    const onReadOnly = vi.fn();
    const { container, onChange } = mount(baseDoc(), { readOnly: true, onReadOnly });
    run(() => fireEvent.click(nodeEl(container, "b")));
    // No action bar and no ＋ affordances, even on hover.
    expect(screen.queryByRole("button", { name: "Topic info" })).toBeNull();
    run(() =>
      fireEvent.pointerOver(nodeEl(container, "b").firstElementChild as HTMLElement, {
        pointerType: "mouse",
      }),
    );
    expect(container.querySelector(".mm-view-only")).toBeTruthy(); // CSS hides the affordances
    // Editing keys and double-click do nothing but explain why.
    run(() => fireEvent.keyDown(document, { key: "Tab" }));
    run(() => fireEvent.keyDown(document, { key: "Delete" }));
    run(() => fireEvent.keyDown(document, { key: "x" }));
    run(() => fireEvent.doubleClick(nodeEl(container, "b").firstElementChild as HTMLElement));
    expect(container.querySelector('[contenteditable="true"]')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    expect(onReadOnly).toHaveBeenCalled();
    // No right-click menu.
    run(() => fireEvent.contextMenu(nodeEl(container, "b")));
    expect(screen.queryByRole("menu")).toBeNull();
    // Folding is reading: the collapse toggle still works and is saved.
    run(() => fireEvent.click(screen.getAllByRole("button", { name: "Collapse" })[0]));
    const folded = onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(!!folded.root.collapsed || folded.root.children.some((c) => c.collapsed)).toBe(true);
  });

  it("the action bar's ⓘ asks the app to open the inspector (it no longer opens on select)", () => {
    const onOpenInfo = vi.fn();
    const { container } = mount(baseDoc(), { onOpenInfo });
    run(() => fireEvent.click(nodeEl(container, "b")));
    expect(onOpenInfo).not.toHaveBeenCalled();
    run(() => fireEvent.click(screen.getByRole("button", { name: "Topic info" })));
    expect(onOpenInfo).toHaveBeenCalledTimes(1);
  });

  it("the on-selection action bar wires note + priority quick-actions (UI-3)", () => {
    const onOpenNote = vi.fn();
    const { container, onChange } = mount(baseDoc(), { onOpenNote });
    // Nothing selected → no action bar.
    expect(screen.queryByRole("button", { name: /Add note/ })).toBeNull();
    // Selecting a note-less, priority-less node reveals the note + priority quick-actions in the
    // contextual action bar (the popover above the selection — note/priority moved here from the hover pill).
    run(() => fireEvent.click(nodeEl(container, "b")));
    // ⚑ opens the category rows (Priority / Status / Mood / Vote) under the bar.
    const catBtn = screen.getByRole("button", { name: "Priority, status, mood and vote" });
    expect(catBtn.getAttribute("aria-expanded")).toBe("false");
    run(() => fireEvent.click(catBtn));
    expect(catBtn.getAttribute("aria-expanded")).toBe("true");
    // Picking High sets the priority on the topic.
    run(() => fireEvent.click(screen.getByRole("radio", { name: "High priority" })));
    expect(onChange).toHaveBeenCalled();
    // …and a Status picked in the same panel replaces any other status on the topic (one per category).
    run(() => fireEvent.click(screen.getByRole("radio", { name: "Status: Red" })));
    run(() => fireEvent.click(screen.getByRole("radio", { name: "Status: Green" })));
    const b = (onChange.mock.calls.at(-1)?.[0] as MindMapDoc).root.children.find(
      (c) => c.id === "b",
    );
    expect(b?.icons).toEqual(["🟢"]);
    expect(b?.task?.priority).toBe(1);
    // Add-note asks the app to open the inspector's Notes tab.
    const noteBtn = screen.getByRole("button", { name: /Add note/ });
    run(() => fireEvent.click(noteBtn));
    expect(onOpenNote).toHaveBeenCalled();
  });

  it("sets a node's image / attachment by id — the drag-a-file-onto-a-topic handle path (#4)", () => {
    const { h, onChange } = mount();
    expect(h.setNodeImage("b", { url: "data:image/png;base64,AAAA", width: 10, height: 10 })).toBe(
      true,
    );
    expect(
      h.addNodeAttachment("b", { name: "spec.txt", dataUrl: "data:text/plain,hi", size: 2 }),
    ).toBe(true);
    // A missing node id is a no-op that reports false (the dropped-on node may have been deleted).
    expect(h.setNodeImage("ghost", { url: "data:image/png;base64,AAAA" })).toBe(false);
    expect(h.addNodeAttachment("ghost", { name: "x", dataUrl: "data:,", size: 0 })).toBe(false);
    expect(onChange).toHaveBeenCalled();
  });

  it("double-clicks the empty canvas to create a floating topic and edit it (#6)", () => {
    const { container, onChange } = mount();
    const pane = container.querySelector(".react-flow__pane") as HTMLElement;
    expect(pane).toBeTruthy();
    run(() => fireEvent.doubleClick(pane));
    expect(onChange).toHaveBeenCalled();
    // Lands straight in inline edit of the new topic.
    expect(container.querySelector('[contenteditable="true"]')).toBeTruthy();
  });

  it("names the canvas region for assistive tech and exposes the skip-link target id", () => {
    const { container } = mount();
    const canvas = container.querySelector("#mm-canvas") as HTMLElement;
    expect(canvas).toBeTruthy();
    expect(canvas.tagName).toBe("SECTION"); // a named landmark region, not an anonymous div
    expect(canvas.getAttribute("aria-roledescription")).toBe("mind map canvas");
    expect(canvas.getAttribute("aria-label")).toMatch(/^Mind map:/);
    // A polite live region narrates the selection for screen readers.
    expect(canvas.querySelector('[aria-live="polite"]')).toBeTruthy();
  });

  it("first-run: on an empty map the keymap falls back to root, so Tab acts with nothing selected", () => {
    const empty: MindMapDoc = { ...baseDoc(), root: { id: "root", topic: "Root", children: [] } };
    const { onSelect, onChange } = mount(empty);
    // Nothing is auto-selected — the fresh-map Map-panel view is unchanged…
    expect(onSelect).not.toHaveBeenCalled();
    // …but the canvas keymap falls back to the root, so Tab immediately adds a child to it
    // (previously a no-op against the null selection — the coachmark's instruction was a lie).
    run(() => fireEvent.keyDown(document, { key: "Tab" }));
    const doc = onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    expect(doc.root.children).toHaveLength(1);
  });

  it("the empty-map fallback is empty-map-only: Tab does nothing on a populated map with no selection", () => {
    const { onChange } = mount(); // baseDoc is populated, nothing selected
    run(() => fireEvent.keyDown(document, { key: "Tab" }));
    expect(onChange).not.toHaveBeenCalled(); // no invented target → no-op
  });

  it("shows the empty-map coachmark until the first edit, never on a populated map (#1)", () => {
    // Populated map → no coachmark.
    const populated = mount(baseDoc());
    expect(screen.queryByText("Start your map")).toBeNull();
    populated.unmount();
    // Bare root (≤1 topic) → coachmark visible.
    const empty: MindMapDoc = { ...baseDoc(), root: { id: "root", topic: "Root", children: [] } };
    const { container } = mount(empty);
    expect(screen.getByText("Start your map")).toBeTruthy();
    // Entering edit (F2 on the selected root) dismisses it for good.
    run(() => fireEvent.click(nodeEl(container, "root")));
    run(() => fireEvent.keyDown(document, { key: "F2" }));
    expect(screen.queryByText("Start your map")).toBeNull();
  });

  it("phrases the empty-map coachmark for touch on a phone-width viewport (#1)", () => {
    // useIsMobile reads matchMedia("(max-width: 640px)"); make it match so the canvas renders in its
    // phone mode. The coachmark then swaps its keyboard gestures for the tap equivalents.
    const realMatchMedia = window.matchMedia;
    window.matchMedia = ((q: string) =>
      ({
        matches: /max-width:\s*640px/.test(q),
        media: q,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }) as unknown as MediaQueryList) as typeof window.matchMedia;
    try {
      const empty: MindMapDoc = { ...baseDoc(), root: { id: "root", topic: "Root", children: [] } };
      mount(empty);
      expect(screen.getByText(/double-tap a topic to rename/i)).toBeTruthy();
      expect(screen.queryByText(/for a sibling/i)).toBeNull();
    } finally {
      window.matchMedia = realMatchMedia;
    }
  });

  it("draws a relationship via the Link to… gesture — silently, then inline-labels it", async () => {
    const { container, onChange } = mount();
    run(() => fireEvent.contextMenu(nodeEl(container, "a")));
    run(() => fireEvent.click(within(openMenu() as HTMLElement).getByText("Link to…")));
    expect(screen.getByText(/Click a target node/)).toBeTruthy();
    // Completing the link creates it IMMEDIATELY (no modal) …
    run(() => fireEvent.click(nodeEl(container, "b")));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const link = (onChange.mock.calls.at(-1)?.[0] as MindMapDoc).links?.[0];
    expect(link).toMatchObject({ from: "a", to: "b" });
    expect(link?.label).toBeUndefined(); // unlabelled until the user types
    // … and opens the label for inline editing right on the line.
    const input = (await screen.findByLabelText("Relationship label")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "depends" } });
    run(() => fireEvent.keyDown(input, { key: "Enter" }));
    await waitFor(() =>
      expect((onChange.mock.calls.at(-1)?.[0] as MindMapDoc).links?.[0]?.label).toBe("depends"),
    );
  });

  it("commits inline edits and runs the node affordances (link / progress / collapse)", () => {
    const doc: MindMapDoc = {
      schemaVersion: 1,
      id: "edit1",
      title: "Edit",
      root: {
        id: "root",
        topic: "Root",
        children: [
          {
            id: "a",
            topic: "Alpha",
            hyperlink: "https://example.com",
            note: "a note",
            task: { progress: 0.25 },
            children: [{ id: "a1", topic: "Alpha 1", children: [] }],
          },
        ],
      },
    };
    const onOpenNote = vi.fn();
    const { container, onChange, h } = mount(doc, { onOpenNote });
    const editable = (): Element => {
      const e = container.querySelector('[contenteditable="true"]');
      if (!e) throw new Error("no contenteditable in edit mode");
      return e;
    };

    // Inline edit: double-click the topic text → contenteditable (covers editingApi.beginEdit) →
    // Enter commits + adds a sibling. The onDoubleClick lives on TopicNode's inner div, so fire on
    // the text element and let it bubble.
    run(() =>
      fireEvent.doubleClick(within(nodeEl(container, "a") as HTMLElement).getByText("Alpha")),
    );
    run(() => fireEvent.keyDown(editable(), { key: "Enter" })); // commitAndAdd sibling

    // Re-enter edit via F2 for the Tab / Escape / blur commit paths.
    const editA = () => {
      run(() => h.focusNode("a"));
      run(() => fireEvent.keyDown(document, { key: "F2" }));
    };
    editA();
    run(() => fireEvent.keyDown(editable(), { key: "Tab" })); // commitAndAdd child
    editA();
    run(() => fireEvent.keyDown(editable(), { key: "Escape" })); // cancelEdit
    editA();
    run(() => fireEvent.blur(editable())); // commitEdit

    // Node affordances: follow the hyperlink (openLink → window.open, stubbed), step the task pie
    // (cycleProgress), and toggle collapse (the root also has a collapse button → take the first).
    run(() => fireEvent.click(screen.getByTitle(/Follow link/)));
    expect(window.open).toHaveBeenCalled();
    run(() => fireEvent.click(screen.getByTitle(/click to change/)));
    // 📝 indicator (present only because the node has a note) → asks the app to open the Notes tab.
    // Do this before the collapse below, which collapses the root and hides the node.
    run(() => fireEvent.click(screen.getByTitle("Show note")));
    expect(onOpenNote).toHaveBeenCalled();
    run(() => fireEvent.click(screen.getAllByTitle(/Collapse|Expand/)[0]));
    expect(onChange).toHaveBeenCalled();
  });

  it("shows a roll-up badge on a node bound to a source map (I11)", () => {
    const rollupDoc: MindMapDoc = {
      schemaVersion: 1,
      id: "rd",
      title: "T",
      root: {
        id: "root",
        topic: "R",
        children: [{ id: "a", topic: "Mirrors", rollup: "src-map-id", children: [] }],
      },
    };
    mount(rollupDoc);
    expect(screen.getByLabelText("Roll-up source")).toBeTruthy();
  });

  it("coalesces a rapid task-pie spree into a single undo (S4)", () => {
    const taskDoc: MindMapDoc = {
      schemaVersion: 1,
      id: "td",
      title: "T",
      root: {
        id: "root",
        topic: "R",
        children: [{ id: "a", topic: "Task", task: { progress: 0.25 }, children: [] }],
      },
    };
    const { onChange } = mount(taskDoc);
    onChange.mockClear();
    const pie = () => screen.getByTitle(/click to change/);
    // Three quick clicks (0.25 → 0.5 → 0.75 → 1.0) within the coalesce window.
    run(() => fireEvent.click(pie()));
    run(() => fireEvent.click(pie()));
    run(() => fireEvent.click(pie()));
    const after = onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    expect(findAnyNode(after, "a")?.task?.progress).toBe(1);
    // A single undo reverts the WHOLE spree back to the pre-spree 0.25 (not just one step).
    run(() => fireEvent.keyDown(document, { key: "z", ctrlKey: true }));
    const undone = onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    expect(findAnyNode(undone, "a")?.task?.progress).toBe(0.25);
  });

  it("makes a drag in a colour picker one undo step", () => {
    const { ref, onChange } = mount();
    const last = () => onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    for (const c of ["#111111", "#222222", "#333333"]) run(() => ref.current?.setBackground(c));
    for (const c of ["#444444", "#555555"]) run(() => ref.current?.setAccentColor(c));
    expect(last().meta).toMatchObject({ background: "#333333", accentColor: "#555555" });
    run(() => fireEvent.keyDown(document, { key: "z", ctrlKey: true }));
    expect(last().meta?.accentColor).toBeUndefined();
    expect(last().meta?.background).toBe("#333333");
    run(() => fireEvent.keyDown(document, { key: "z", ctrlKey: true }));
    expect(last().meta?.background).toBeUndefined();
  });

  it("sets a whole design in one undo step", () => {
    const { ref, onChange } = mount();
    const last = () => onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    const design = {
      connectorStyle: "elbow",
      branchGrowth: "bold",
      accentColor: "#7c83ff",
    } as const;
    run(() => expect(ref.current?.setDesign(design)).toBe(true));
    expect(last().meta).toMatchObject(design);
    run(() => fireEvent.keyDown(document, { key: "z", ctrlKey: true }));
    expect(last().meta?.connectorStyle).toBeUndefined();
    expect(last().meta?.accentColor).toBeUndefined();
    run(() => ref.current?.setDesign({ fontFamily: "serif", branchGrowth: "bold" }));
    expect(last().meta).toMatchObject({ fontFamily: "serif", branchGrowth: "bold" });
    run(() => fireEvent.keyDown(document, { key: "z", ctrlKey: true }));
    expect(last().meta?.fontFamily).toBeUndefined();
    expect(last().meta?.branchGrowth).toBeUndefined();
  });

  it("toggles the minimap, follows in-map / map links, and edits a relationship edge", () => {
    const doc: MindMapDoc = {
      schemaVersion: 1,
      id: "links1",
      title: "Links",
      root: {
        id: "root",
        topic: "Root",
        children: [
          { id: "a", topic: "A", hyperlink: "#node=b", children: [] },
          { id: "b", topic: "B", hyperlink: "#map=m2", children: [] },
        ],
      },
      links: [{ id: "l1", from: "a", to: "b", label: "rel" }],
    };
    const onSelectEdge = vi.fn();
    const { container, onMapLink, onChange, h } = mount(doc, { onSelectEdge });
    // Minimap: off by default; toggled from the zoom menu (covers toggleMinimap + its localStorage write).
    expect(document.querySelector(".react-flow__minimap")).toBeNull();
    const toggleMinimap = () => {
      run(() => fireEvent.click(screen.getByRole("button", { name: /zoom and minimap options/ })));
      run(() => fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /Show minimap/ })));
    };
    toggleMinimap();
    expect(document.querySelector(".react-flow__minimap")).toBeTruthy();
    expect(localStorage.getItem("mindmap-minimap-open")).toBe("true");
    run(() => fireEvent.keyDown(document, { key: "Escape" }));
    toggleMinimap();
    expect(document.querySelector(".react-flow__minimap")).toBeNull();
    // openLink kinds: in-map jump (#node= → focusNodeById) and map link (#map= → onMapLink).
    run(() =>
      fireEvent.click(within(nodeEl(container, "a") as HTMLElement).getByTitle(/Follow link/)),
    );
    run(() =>
      fireEvent.click(within(nodeEl(container, "b") as HTMLElement).getByTitle(/Follow link/)),
    );
    expect(onMapLink).toHaveBeenCalledWith("m2", undefined); // bare #map= link → no target node

    // Relationship edge: clicking it selects the edge and surfaces the resolved SelectedEdge. RF
    // wires the edge click on the wide invisible interaction path (the visible <g> has none).
    const edgeHit = () =>
      (container.querySelector(".react-flow__edge-interaction") ??
        container.querySelector(".react-flow__edge-path")) as Element;
    run(() => fireEvent.click(edgeHit()));
    expect(onSelectEdge).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: "l1", label: "rel", arrow: "to", dash: "dashed" }),
    );

    // The imperative edge mutators apply to the selected edge.
    run(() => h.setLinkArrow("both"));
    run(() => h.setLinkStyle({ color: "#ff0000", dash: "dotted" }));
    run(() => h.setLinkLabel("depends on"));
    const link = () => (onChange.mock.calls.at(-1)?.[0] as MindMapDoc).links?.[0];
    expect(link()).toMatchObject({
      arrow: "both",
      color: "#ff0000",
      dash: "dotted",
      label: "depends on",
    });
    // Each edit re-fires onSelectEdge with the freshly-resolved edge (no re-select needed) so the
    // inspector's controls reflect the change live, not selection-time state.
    expect(onSelectEdge).toHaveBeenLastCalledWith(
      expect.objectContaining({
        id: "l1",
        arrow: "both",
        color: "#ff0000",
        dash: "dotted",
        label: "depends on",
      }),
    );

    // Selecting a node clears the edge selection (mutually exclusive).
    run(() => fireEvent.click(nodeEl(container, "a")));
    expect(onSelectEdge).toHaveBeenLastCalledWith(null);
    // With no edge selected, the edge mutators are no-ops returning false.
    let ret: boolean | undefined;
    run(() => {
      ret = h.deleteLink();
    });
    expect(ret).toBe(false);

    // Re-select + delete the edge via the handle.
    run(() => fireEvent.click(edgeHit()));
    run(() => h.deleteLink());
    expect((onChange.mock.calls.at(-1)?.[0] as MindMapDoc).links).toBeUndefined();
  });

  it("status-bar view switcher reports the picked view; hidden without activeView/onSetView", () => {
    // Absent altogether when the caller opts out (no activeView/onSetView) — the default `mount()`.
    const { container } = mount();
    expect(container.querySelector('[aria-label="Switch view"]')).toBeNull();

    const onSetView = vi.fn();
    render(<FlowMindMap doc={baseDoc()} activeView="outline" onSetView={onSetView} />);
    const group = screen.getByRole("group", { name: "Switch view" });
    const mapBtn = within(group).getByRole("button", { name: "Map" });
    const outlineBtn = within(group).getByRole("button", { name: "Outline" });
    const boardBtn = within(group).getByRole("button", { name: "Board" });
    // The active view is pressed; the other two aren't.
    expect(outlineBtn.getAttribute("aria-pressed")).toBe("true");
    expect(mapBtn.getAttribute("aria-pressed")).toBe("false");
    expect(boardBtn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(boardBtn);
    expect(onSetView).toHaveBeenCalledWith("board");
    fireEvent.click(mapBtn);
    expect(onSetView).toHaveBeenCalledWith("map");
  });

  it("re-syncs on live direction / numbering / filter prop changes", () => {
    const doc = baseDoc();
    const { rerender, ref } = mount(doc);
    const view = (over: Partial<React.ComponentProps<typeof FlowMindMap>>) => (
      <FlowMindMap doc={doc} ref={ref} {...over} />
    );
    run(() => rerender(view({ direction: "brace" }))); // direction effect → sync(brace)
    run(() => rerender(view({ direction: "brace", numbered: true }))); // numbering effect → sync
    run(() => rerender(view({ direction: "brace", numbered: true, litIds: new Set(["a"]) }))); // filter
    run(() => rerender(view({ direction: "side", numbered: false, litIds: null })));
    expect(ref.current).toBeTruthy();
  });

  it("selects + edits overlays (boundary/summary/callout) with 4-way mutual exclusivity", () => {
    const doc: MindMapDoc = {
      schemaVersion: 1,
      id: "ov1",
      title: "Overlays",
      root: {
        id: "root",
        topic: "R",
        children: [
          {
            id: "a",
            topic: "A",
            callouts: [{ id: "c1", text: "note", dx: 10, dy: 0 }],
            children: [],
          },
          { id: "b", topic: "B", children: [] },
        ],
      },
      boundaries: [{ id: "bd1", nodeIds: ["a"], label: "Box" }],
      summaries: [{ id: "s1", nodeIds: ["a"], label: "Sum" }],
      links: [{ id: "l1", from: "a", to: "b", label: "rel" }],
    };
    const onSelectOverlay = vi.fn();
    const onSelectEdge = vi.fn();
    const { container, onChange, h } = mount(doc, { onSelectOverlay, onSelectEdge });
    const lastDoc = () => onChange.mock.calls.at(-1)?.[0] as MindMapDoc;

    // Click the boundary's label chip → selects the boundary.
    run(() => fireEvent.click(screen.getByText("Box")));
    expect(onSelectOverlay).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: "boundary", id: "bd1" }),
    );
    // Edit + delete via the handle act on the selected overlay.
    run(() => h.setOverlayLabel("Scope"));
    expect(lastDoc().boundaries?.[0]?.label).toBe("Scope");

    // Colour the selected boundary; the swatch re-emits with the new colour, "" resets it.
    run(() => h.setOverlayColor("#3f9e6e"));
    expect(lastDoc().boundaries?.[0]?.color).toBe("#3f9e6e");
    expect(onSelectOverlay).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: "boundary", id: "bd1", color: "#3f9e6e" }),
    );
    run(() => h.setOverlayColor(""));
    expect(lastDoc().boundaries?.[0]?.color).toBeUndefined();

    // Selecting the summary clears the boundary (overlay→overlay).
    run(() => fireEvent.click(screen.getByText("Sum")));
    expect(onSelectOverlay).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: "summary", id: "s1" }),
    );

    // Selecting a node clears the overlay (mutual exclusivity).
    run(() => fireEvent.click(nodeEl(container, "a")));
    expect(onSelectOverlay).toHaveBeenLastCalledWith(null);
    // With no overlay selected, the overlay mutators are no-ops returning false.
    let ret: boolean | undefined;
    run(() => {
      ret = h.deleteOverlay();
    });
    expect(ret).toBe(false);
    run(() => {
      ret = h.setOverlayColor("#000");
    });
    expect(ret).toBe(false);

    // Selecting an edge then an overlay each clears the other (4-way exclusivity).
    const edgeHit = () =>
      (container.querySelector(".react-flow__edge-interaction") ??
        container.querySelector(".react-flow__edge-path")) as Element;
    run(() => fireEvent.click(edgeHit()));
    expect(onSelectEdge).toHaveBeenLastCalledWith(expect.objectContaining({ id: "l1" }));
    run(() => fireEvent.click(screen.getByText("Sum")));
    expect(onSelectEdge).toHaveBeenLastCalledWith(null); // overlay select cleared the edge

    // deleteOverlay on the selected summary removes it + fires null.
    run(() => h.deleteOverlay());
    expect(lastDoc().summaries).toBeUndefined();
    expect(onSelectOverlay).toHaveBeenLastCalledWith(null);
  });

  it("renames a summary IN PLACE (double-click the chip; empty commit deletes; Escape cancels)", async () => {
    const doc: MindMapDoc = {
      schemaVersion: 1,
      id: "sumr",
      title: "SumRename",
      root: {
        id: "root",
        topic: "R",
        children: [{ id: "a", topic: "A", children: [] }],
      },
      summaries: [{ id: "s1", nodeIds: ["a"], label: "Sum" }],
    };
    const { onChange } = mount(doc);
    const lastDoc = () => onChange.mock.calls.at(-1)?.[0] as MindMapDoc;

    // Double-click the label chip → an inline input replaces it (no modal).
    run(() => fireEvent.doubleClick(screen.getByText("Sum")));
    const input = (await screen.findByLabelText("Summary label")) as HTMLInputElement;
    expect(input.value).toBe("Sum");
    fireEvent.change(input, { target: { value: "Phase 1" } });
    run(() => fireEvent.keyDown(input, { key: "Enter" }));
    await waitFor(() => expect(lastDoc().summaries?.[0]?.label).toBe("Phase 1"));

    // Escape cancels without committing.
    run(() => fireEvent.doubleClick(screen.getByText("Phase 1")));
    const input2 = (await screen.findByLabelText("Summary label")) as HTMLInputElement;
    fireEvent.change(input2, { target: { value: "discarded" } });
    run(() => fireEvent.keyDown(input2, { key: "Escape" }));
    expect(lastDoc().summaries?.[0]?.label).toBe("Phase 1");

    // Committing an empty label removes the summary (the old prompt's semantics, kept).
    run(() => fireEvent.doubleClick(screen.getByText("Phase 1")));
    const input3 = (await screen.findByLabelText("Summary label")) as HTMLInputElement;
    fireEvent.change(input3, { target: { value: "" } });
    run(() => fireEvent.keyDown(input3, { key: "Enter" }));
    await waitFor(() => expect(lastDoc().summaries).toBeUndefined());
  });

  it("edge right-click opens a relationship menu (label / arrows / line / type / delete)", async () => {
    const doc: MindMapDoc = {
      schemaVersion: 1,
      id: "edgemenu",
      title: "EdgeMenu",
      root: {
        id: "root",
        topic: "R",
        children: [
          { id: "a", topic: "A", children: [] },
          { id: "b", topic: "B", children: [] },
        ],
      },
      links: [{ id: "l1", from: "a", to: "b", label: "rel" }],
    };
    const onSelectEdge = vi.fn();
    const { container, onChange } = mount(doc, { onSelectEdge });
    const lastDoc = () => onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    const edgeHit = () =>
      (container.querySelector(".react-flow__edge-interaction") ??
        container.querySelector(".react-flow__edge-path")) as Element;

    // Right-click selects the edge (inspector follows) and opens the menu — no delete confirm.
    run(() => fireEvent.contextMenu(edgeHit()));
    expect(onSelectEdge).toHaveBeenLastCalledWith(expect.objectContaining({ id: "l1" }));
    const menu = await screen.findByRole("menu", { name: "Relationship actions" });
    expect(within(menu).getByText("Edit label")).toBeTruthy();

    // The style chips write through: flip the arrowheads to ↔ and the line to solid.
    run(() => fireEvent.click(within(menu).getByRole("button", { name: "Arrowheads: both" })));
    expect(lastDoc().links?.[0]?.arrow).toBe("both");
    run(() => fireEvent.click(within(menu).getByRole("button", { name: "Line style: solid" })));
    expect(lastDoc().links?.[0]?.dash).toBe("solid");
    run(() =>
      fireEvent.click(within(menu).getByRole("button", { name: "Relationship type: blocks" })),
    );
    expect(lastDoc().links?.[0]?.type).toBe("blocks");

    // "Edit label" hands off to the inline editor on the line.
    run(() => fireEvent.click(within(menu).getByText("Edit label")));
    expect(await screen.findByLabelText("Relationship label")).toBeTruthy();

    // Reopen and delete — one click, undoable, no confirm dialog.
    run(() => fireEvent.contextMenu(edgeHit()));
    const menu2 = await screen.findByRole("menu", { name: "Relationship actions" });
    run(() => fireEvent.click(within(menu2).getByText("Delete relationship")));
    expect(lastDoc().links).toBeUndefined();
  });

  it("deletes the selected overlay with the Delete key", () => {
    const doc: MindMapDoc = {
      schemaVersion: 1,
      id: "ovk",
      title: "OK",
      root: {
        id: "root",
        topic: "R",
        children: [
          { id: "a", topic: "A", children: [] },
          { id: "b", topic: "B", children: [] },
        ],
      },
      boundaries: [{ id: "bd1", nodeIds: ["a"], label: "Box" }],
    };
    const { onChange } = mount(doc);
    const lastDoc = () => onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    run(() => fireEvent.click(screen.getByText("Box"))); // select the boundary
    run(() => fireEvent.keyDown(document, { key: "Delete" })); // Delete-key listener removes it
    expect(lastDoc()?.boundaries ?? []).toEqual([]);
  });

  it("restores a tab session: seeds the undo history (reports it) and round-trips via getSession", () => {
    const prior = baseDoc("prior"); // a prior snapshot to seed the undo stack with
    const onHistory = vi.fn();
    const { h } = mount(baseDoc(), {
      initialSession: {
        viewport: { x: 10, y: 20, zoom: 1.5 },
        history: { past: [{ doc: prior, anchor: null }], future: [] },
      },
      onHistory,
    });
    // The restored undo depth is reported on mount, so the chrome's Undo button enables.
    expect(onHistory).toHaveBeenCalledWith(true, false);
    // getSession round-trips the seeded history + returns a viewport object.
    const session = h.getSession();
    expect(session.history.past).toHaveLength(1);
    expect(session.history.past[0].doc.id).toBe("prior");
    expect(typeof session.viewport.zoom).toBe("number");
  });

  it("a fresh canvas (no initialSession) reports an empty history + captures one via getSession", () => {
    const onHistory = vi.fn();
    const { h } = mount(baseDoc(), { onHistory });
    expect(onHistory).toHaveBeenCalledWith(false, false); // nothing to undo/redo on a fresh mount
    expect(h.getSession().history.past).toHaveLength(0);
  });

  it("commits an inline edit of a floating topic", () => {
    const doc = baseDoc();
    doc.floatingTopics = [{ id: "f", topic: "Float", pos: { x: 400, y: 300 }, children: [] }];
    const { container, onChange } = mount(doc);
    fireEvent.doubleClick(within(nodeEl(container, "f") as HTMLElement).getByText("Float"));
    const editor = container.querySelector('[contenteditable="true"]') as HTMLElement;
    editor.innerHTML = "Renamed";
    fireEvent.blur(editor);
    expect(onChange.mock.lastCall?.[0].floatingTopics[0].topic).toBe("Renamed");
  });

  it("a plain click on a shape leaves the map, and so redo, untouched", () => {
    const doc = baseDoc();
    doc.shapes = [{ id: "s", kind: "rect", pos: { x: 0, y: 0 }, size: { w: 80, h: 40 } }];
    const { container, onChange } = mount(doc);
    const shape = [...container.querySelectorAll("rect")].find((r) => r.style.cursor === "move");
    if (!shape) throw new Error("shape not rendered");
    fireEvent.pointerDown(shape, { isPrimary: true, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(window, { clientX: 10, clientY: 10 });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.pointerDown(shape, { isPrimary: true, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(window, { clientX: 60, clientY: 10 });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("a finger moves only a selected shape: on another one it pans, and a tap selects", () => {
    const doc = baseDoc();
    doc.shapes = [{ id: "s1", kind: "rect", pos: { x: 0, y: 0 }, size: { w: 100, h: 80 } }];
    const { container } = mount(doc);
    const hit = container.querySelector(".mm-shape-hit") as Element;
    const press = () =>
      fireEvent.pointerDown(hit, { pointerId: 1, pointerType: "touch", isPrimary: true });
    run(press);
    expect(hit.matches(".nopan")).toBe(false); // left to the canvas
    expect(screen.queryByLabelText("Delete shape")).toBeNull();
    run(() => fireEvent.click(hit));
    expect(screen.getByLabelText("Delete shape")).toBeTruthy();
    run(press);
    expect(hit.matches(".nopan")).toBe(true);
  });

  it("a pinch or a right-button drag over a shape doesn't move it", () => {
    const doc = baseDoc();
    doc.shapes = [{ id: "s1", kind: "rect", pos: { x: 0, y: 0 }, size: { w: 100, h: 80 } }];
    const { container, onChange } = mount(doc);
    const hit = container.querySelector(".nodrag.nopan[fill=transparent]") as Element;
    const at = (pointerId: number, clientX: number) => ({ pointerId, clientX, clientY: 10 });
    fireEvent.pointerDown(hit, { ...at(1, 10), isPrimary: true });
    fireEvent.pointerDown(hit, { ...at(2, 90), isPrimary: false });
    fireEvent.pointerMove(window, at(2, 190));
    fireEvent.pointerUp(window, at(2, 190));
    fireEvent.pointerUp(window, at(1, 60));
    fireEvent.pointerDown(hit, { ...at(1, 10), isPrimary: true, button: 2 });
    fireEvent.pointerUp(window, { ...at(1, 60), button: 2 });
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("FlowMindMap selection and menus", () => {
  it("slash menu: the arrow keys move the highlight, and releasing the key keeps it", () => {
    const { container } = mount();
    run(() => fireEvent.click(nodeEl(container, "b")));
    run(() => fireEvent.keyDown(document, { key: "/" }));
    const editable = container.querySelector('[contenteditable="true"]') as HTMLElement;
    const selected = () =>
      [...container.querySelectorAll(".mm-slash-item")].findIndex(
        (el) => el.getAttribute("aria-pressed") === "true",
      );
    expect(selected()).toBe(0);
    run(() => fireEvent.keyDown(editable, { key: "ArrowDown" }));
    run(() => fireEvent.keyUp(editable, { key: "ArrowDown" }));
    expect(selected()).toBe(1);
  });

  it("undo refreshes the inspector of the selected relationship", () => {
    const onSelectEdge = vi.fn();
    const doc = baseDoc();
    doc.links = [{ id: "l1", from: "a", to: "b", label: "old" }];
    const { h, container } = mount(doc, { onSelectEdge });
    run(() =>
      fireEvent.click(container.querySelector('.react-flow__edge[data-id="l1"]') as Element),
    );
    run(() => h.setLinkLabel("new"));
    expect(onSelectEdge).toHaveBeenLastCalledWith(expect.objectContaining({ label: "new" }));
    run(() => fireEvent.keyDown(document, { key: "z", ctrlKey: true }));
    expect(onSelectEdge).toHaveBeenLastCalledWith(expect.objectContaining({ label: "old" }));
  });

  it("selecting a topic lets go of a selected shape, so Delete removes the topic only", () => {
    const doc = baseDoc();
    doc.shapes = [{ id: "s1", kind: "rect", pos: { x: 0, y: 0 }, size: { w: 100, h: 80 } }];
    const { h, container, onChange } = mount(doc);
    const hit = container.querySelector(".nodrag.nopan[fill=transparent]") as Element;
    expect(hit).toBeTruthy();
    run(() => fireEvent.pointerDown(hit, { isPrimary: true }));
    run(() => fireEvent.pointerUp(window));
    expect(screen.getByLabelText("Delete shape")).toBeTruthy();
    run(() => h.focusNode("b"));
    expect(screen.queryByLabelText("Delete shape")).toBeNull();
    run(() => fireEvent.keyDown(document, { key: "Delete" }));
    const last = onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    expect(findAnyNode(last, "b")).toBeNull();
    expect(JSON.stringify(last)).toContain('"s1"');
  });
});

describe("FlowMindMap selection, undo and seeding", () => {
  const editable = (container: HTMLElement): HTMLElement => {
    const el = container.querySelector<HTMLElement>('[contenteditable="true"]');
    if (!el) throw new Error("no contenteditable in edit mode");
    return el;
  };

  it("lets go of a selected relationship when a topic's note is opened", () => {
    const doc = baseDoc();
    doc.root.children[0].note = "n";
    doc.links = [{ id: "l1", from: "a", to: "b" }];
    const onSelectEdge = vi.fn();
    const { container } = mount(doc, { onSelectEdge, onOpenNote: vi.fn() });
    run(() => fireEvent.click(container.querySelector(".react-flow__edge-interaction") as Element));
    expect(onSelectEdge).toHaveBeenLastCalledWith(expect.objectContaining({ id: "l1" }));
    run(() => fireEvent.click(screen.getByTitle("Show note")));
    expect(onSelectEdge).toHaveBeenLastCalledWith(null);
  });

  it("keeps a rename as its own undo step when the topic Enter added is dropped", () => {
    const { container, h, onChange } = mount();
    const last = () => onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    run(() => h.focusNode("a"));
    run(() => fireEvent.keyDown(document, { key: "F2" }));
    editable(container).textContent = "Renamed";
    run(() => fireEvent.keyDown(editable(container), { key: "Enter" })); // commit + add a sibling
    expect(last().root.children).toHaveLength(3);
    run(() => fireEvent.keyDown(editable(container), { key: "Escape" })); // left empty: dropped
    expect(last().root.children.map((c) => c.topic)).toEqual(["Renamed", "Beta"]);
    run(() => h.undo());
    expect(last().root.children.map((c) => c.topic)).toEqual(["Alpha", "Beta"]);
  });

  it("brings hand-placed topics back when free canvas is switched off and on again", () => {
    const { h, onChange } = mount();
    const last = () => onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    run(() => h.setFreeform(true));
    run(() => h.replaceDoc(setNodePos(last(), "a", 700, 300).doc));
    run(() => h.setFreeform(false));
    run(() => h.setFreeform(true));
    expect(findAnyNode(last(), "a")?.pos).toEqual({ x: 700, y: 300 });
  });

  it("seeds the whole map when free canvas is switched on while drilled into a branch", () => {
    const { h, onChange } = mount(baseDoc(), { drillId: "a" });
    run(() => h.setFreeform(true));
    const doc = onChange.mock.calls.at(-1)?.[0] as MindMapDoc;
    const pos = ["root", "a", "a1", "b"].map((id) => findAnyNode(doc, id)?.pos);
    expect(pos.every(Boolean)).toBe(true);
    expect(new Set(pos.map((p) => `${p?.x},${p?.y}`)).size).toBe(4);
  });
});

describe("round 4: copy, export and placement", () => {
  it("leaves Ctrl+C to the browser while text is selected, until a topic is clicked", () => {
    const { container } = mount();
    run(() => fireEvent.click(nodeEl(container, "a")));
    const aside = document.body.appendChild(document.createElement("p"));
    aside.textContent = "selected text";
    window.getSelection()?.selectAllChildren(aside);
    const press = () => {
      const e = new KeyboardEvent("keydown", {
        key: "c",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
      run(() => document.dispatchEvent(e));
      return e.defaultPrevented;
    };
    expect(press()).toBe(false);
    run(() => fireEvent.click(nodeEl(container, "b")));
    expect(press()).toBe(true);
    aside.remove();
  });

  it("has no picture of a topic that isn't on the canvas", () => {
    const folded = baseDoc();
    folded.root.children[0].collapsed = true;
    expect(mount(folded).h.exportSvg("a1")).toBeNull();
    const drilled = mount(baseDoc(), { drillId: "a" }).h;
    expect(drilled.exportSvg("b")).toBeNull();
    expect(drilled.exportSvg("root")).toBeNull();
    expect(drilled.exportSvg("a1")).not.toBeNull();
    expect(drilled.exportSvg()).not.toBeNull();
  });

  it("has a picture of every branch while drilled into one, for a slide deck", async () => {
    const { h } = mount(baseDoc(), { drillId: "a" });
    const { h: undrilled } = mount(baseDoc());
    for (const id of ["a", "a1", "b", "root"]) {
      const fill = async (x: MindMapHandle) =>
        (await x.exportSvg(id, false, true)?.text())?.match(
          /<rect[^>]*rx="[^>]*fill="([^"]+)/,
        )?.[1];
      expect(await fill(h), id).toBe(await fill(undrilled));
    }
    const whole = await h.exportSvg("root", false, true)?.text();
    expect(whole).toContain(">Beta<");
    expect(await h.exportSvg()?.text()).not.toContain(">Beta<");
  });

  it("puts sticky notes clear of the topics and of each other in free layout", () => {
    const d = baseDoc();
    d.meta = { freeform: true };
    const { h, onChange } = mount(d);
    run(() => h.addStickyNote());
    run(() => h.addStickyNote());
    const [one, two] = ((onChange.mock.lastCall?.[0] as MindMapDoc).floatingTopics ?? []).map(
      (f) => f.pos,
    );
    expect(one?.y).toBeGreaterThan(40); // the central topic covers that place in jsdom
    expect(two?.y).toBeGreaterThan(one?.y ?? 0);
  });

  it("puts a topic where the canvas was double-clicked, in free layout only", () => {
    const added = (freeform: boolean) => {
      const d = baseDoc();
      d.meta = { freeform };
      const { container, onChange } = mount(d);
      const pane = container.querySelector(".react-flow__pane") as Element;
      run(() => fireEvent.doubleClick(pane, { clientX: 300, clientY: 200 }));
      return (onChange.mock.lastCall?.[0] as MindMapDoc).floatingTopics?.at(-1)?.pos;
    };
    expect(added(true)).toEqual({ x: expect.any(Number), y: expect.any(Number) });
    expect(added(false)).toBeUndefined();
  });

  it("puts another map's topics beside the selected one in Free layout, whatever ids they have", () => {
    const d = baseDoc();
    d.meta = { freeform: true };
    d.root.pos = { x: 0, y: 0 };
    for (const [i, c] of d.root.children.entries()) c.pos = { x: 200, y: i * 80 };
    const { h, onChange, container } = mount(d);
    run(() => fireEvent.click(nodeEl(container, "b")));
    run(() =>
      h.addSubtreeToSelected([
        { id: d.root.id, topic: "Other", children: [], pos: { x: 5, y: 5 } },
      ]),
    );
    const added = findAnyNode(onChange.mock.lastCall?.[0] as MindMapDoc, "b")?.children.at(-1);
    expect(added?.topic).toBe("Other");
    expect(added?.pos?.x).toBeGreaterThan(200);
  });

  it("turns edits down in read-only mode without claiming they happened", () => {
    const { h, onChange, onDelete, container } = mount(baseDoc(), { readOnly: true });
    run(() => fireEvent.click(nodeEl(container, "b")));
    let results: unknown[] = [];
    run(() => {
      results = [
        h.addFloatingTopic("x"),
        h.quickAdd("x"),
        h.addSubtreeToSelected([{ id: "n", topic: "N", children: [] }]),
        h.addOutlineChild("a"),
      ];
      h.deleteSelected();
    });
    expect(results).toEqual([false, false, false, null]);
    expect(onDelete).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("round 5: drilled in, read-only and filtered", () => {
  const last = (onChange: { mock: { lastCall?: unknown[] } }) =>
    onChange.mock.lastCall?.[0] as MindMapDoc;
  const key = (init: KeyboardEventInit) =>
    run(() => document.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init })));

  it("adds new topics inside the branch drilled into, where they are drawn", () => {
    const { h, onChange, container } = mount(baseDoc(), { drillId: "a" });
    const kids = () => findAnyNode(last(onChange), "a")?.children.length;
    run(() => fireEvent.click(nodeEl(container, "a")));
    key({ key: "Enter" });
    expect(kids()).toBe(2);
    expect(container.querySelector("[contenteditable=true]")).not.toBeNull();
    run(() => h.addStickyNote());
    expect(kids()).toBe(3);
    run(() => h.addFloatingTopic("Loose"));
    expect(kids()).toBe(4);
    const pane = container.querySelector(".react-flow__pane") as Element;
    run(() => fireEvent.doubleClick(pane, { clientX: 300, clientY: 200 }));
    expect(kids()).toBe(5);
    expect(last(onChange).floatingTopics ?? []).toEqual([]);
    expect(last(onChange).root.children).toHaveLength(baseDoc().root.children.length);
  });

  it("doesn't indent the top topic of the branch drilled into, and says so", () => {
    const onHint = vi.fn();
    const { onChange, container } = mount(baseDoc(), { drillId: "b", onHint });
    run(() => fireEvent.click(nodeEl(container, "b")));
    onChange.mockClear();
    key({ key: "ArrowRight", altKey: true, shiftKey: true });
    expect(onChange).not.toHaveBeenCalled();
    expect(onHint).toHaveBeenLastCalledWith(expect.stringContaining("the top of the branch"));
  });

  it("doesn't move a topic out of the branch drilled into, and says so", () => {
    const onHint = vi.fn();
    const { h, onChange } = mount(baseDoc(), { drillId: "a", onHint });
    let detached: unknown;
    run(() => {
      detached = h.detachBranch("a1");
    });
    expect(detached).toBe(false);
    expect(onHint).toHaveBeenCalledWith(expect.stringMatching(/Show the whole map first/));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("folds the parent again when the topic Tab added to it is dropped", () => {
    const d = baseDoc();
    d.root.children[0].collapsed = true;
    const { onChange, container } = mount(d);
    run(() => fireEvent.click(nodeEl(container, "a")));
    key({ key: "Tab" });
    expect(findAnyNode(last(onChange), "a")?.collapsed).toBeFalsy();
    const editor = container.querySelector("[contenteditable=true]") as Element;
    run(() => fireEvent.keyDown(editor, { key: "Escape" }));
    expect(last(onChange)).toEqual(d);
  });

  it("opens no label editor in read-only mode, and keeps the selection on a refused delete", () => {
    const d = baseDoc();
    d.root.children[0].callouts = [{ id: "c", text: "Bubble", dx: 20, dy: 20 }];
    d.summaries = [{ id: "s", nodeIds: ["a"], label: "Sum" }];
    const onReadOnly = vi.fn();
    const { h, container } = mount(d, { readOnly: true, onReadOnly });
    for (const text of ["Bubble", "Sum"]) {
      const label = [...container.querySelectorAll("span,button,div")].find(
        (el) => el.children.length === 0 && el.textContent === text,
      ) as Element;
      onReadOnly.mockClear();
      run(() => fireEvent.click(label));
      run(() => fireEvent.doubleClick(label));
      expect(onReadOnly).toHaveBeenCalledTimes(1);
    }
    expect(container.querySelector(".react-flow textarea, .react-flow input")).toBeNull();
    let results: unknown[] = [];
    run(() => {
      results = [h.deleteOverlay(), h.replaceTopics("Alpha", "X")];
    });
    expect(results).toEqual([false, null]);
  });

  it("lets the mouse reach a callout", () => {
    const d = baseDoc();
    d.root.children[0].callouts = [{ id: "c", text: "Bubble", dx: 20, dy: 20 }];
    const { container } = mount(d);
    const bubble = container.querySelector('[title="Delete callout"]')?.parentElement;
    expect(bubble?.style.pointerEvents).toBe("auto");
  });

  it("leaves topics the filter hides out of the export", async () => {
    const { h } = mount(baseDoc(), { litIds: new Set(["root", "a", "a1"]), hideUnmatched: true });
    const svg = await (h.exportSvg() as Blob).text();
    expect(svg).toContain("Alpha");
    expect(svg).not.toContain("Beta");
  });

  it("Ctrl+S in a topic's editor saves the text and leaves the editor as it is", () => {
    const { container, onChange } = mount(baseDoc());
    run(() =>
      fireEvent.doubleClick(within(nodeEl(container, "a") as HTMLElement).getByText("Alpha")),
    );
    const editor = () => nodeEl(container, "a").querySelector("span.nodrag") as HTMLElement;
    const before = editor();
    before.textContent = "Typed";
    run(() => fireEvent.keyDown(before, { key: "s", ctrlKey: true }));
    expect(findAnyNode(onChange.mock.lastCall?.[0], "a")?.topic).toBe("Typed");
    expect(editor()).toBe(before);
    expect(before.textContent).toBe("Typed");
  });

  it("keeps Redo when a new topic is dropped again without a word", () => {
    const onHistory = vi.fn();
    const { h, container } = mount(baseDoc(), { onHistory });
    run(() => fireEvent.click(nodeEl(container, "a")));
    run(() => h.quickAdd("x"));
    run(() => h.undo());
    expect(onHistory).toHaveBeenLastCalledWith(false, true);
    run(() => fireEvent.keyDown(document, { key: "Tab" }));
    const editor = container.querySelector("span.nodrag") as HTMLElement;
    run(() => fireEvent.keyDown(editor, { key: "Escape" }));
    expect(onHistory).toHaveBeenLastCalledWith(false, true);
  });

  it("drilled into a branch, quick add lands there and shapes are refused", () => {
    const onHint = vi.fn();
    const { h, onChange } = mount(baseDoc(), { drillId: "a", onHint });
    run(() => h.quickAdd("Quick"));
    const kids = findAnyNode(onChange.mock.lastCall?.[0], "a")?.children;
    expect(kids?.at(-1)?.topic).toBe("Quick");
    onChange.mockClear();
    let added = true;
    run(() => {
      added = h.addShape("rect");
    });
    expect(added).toBe(false);
    expect(onHint).toHaveBeenCalledOnce();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("draws no picture for a topic the filter hides", () => {
    const { h } = mount(baseDoc(), { litIds: new Set(["root", "a"]), hideUnmatched: true });
    expect(h.exportSvg("b")).toBeNull();
    expect(h.exportSvg("a")).not.toBeNull();
  });

  it("selects a topic that is shown after a delete, not one the filter hides", () => {
    const d = baseDoc();
    d.root.children.push({ id: "c", topic: "Gamma", children: [] });
    const onSelect = vi.fn();
    const { h } = mount(d, { litIds: new Set(["root", "c"]), hideUnmatched: true, onSelect });
    run(() => h.focusNode("c"));
    run(() => fireEvent.keyDown(document, { key: "Delete" }));
    expect(onSelect.mock.lastCall?.[0]?.id).toBe("root");
  });

  it("drops a new topic that was saved and then cleared", () => {
    const { container, onChange } = mount(baseDoc());
    run(() => fireEvent.click(nodeEl(container, "b")));
    run(() => fireEvent.keyDown(document, { key: "Tab" }));
    const editor = container.querySelector("span.nodrag") as HTMLElement;
    editor.textContent = "abc";
    run(() => fireEvent.keyDown(editor, { key: "s", ctrlKey: true }));
    expect(findAnyNode(onChange.mock.lastCall?.[0], "b")?.children[0].topic).toBe("abc");
    editor.textContent = "";
    run(() => fireEvent.blur(editor));
    expect(findAnyNode(onChange.mock.lastCall?.[0], "b")?.children).toEqual([]);
  });

  it("keeps undo working from the board, and other keys off the map behind it", () => {
    const { h, container, onChange } = mount(baseDoc());
    run(() => fireEvent.click(nodeEl(container, "b")));
    run(() => h.quickAdd("x"));
    document.body.insertAdjacentHTML("beforeend", "<div data-covers-map></div>");
    onChange.mockClear();
    run(() => fireEvent.keyDown(document, { key: "Delete" }));
    expect(onChange).not.toHaveBeenCalled();
    run(() => fireEvent.keyDown(document, { key: "z", ctrlKey: true }));
    document.body.lastElementChild?.remove();
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("exports a topic with a control character as valid XML", async () => {
    const d = baseDoc();
    d.root.children[0].topic = "one\u000btwo";
    const svg = await (mount(d).h.exportSvg() as Blob).text();
    expect(new DOMParser().parseFromString(svg, "image/svg+xml").querySelector("parsererror")).toBe(
      null,
    );
  });
});

describe("round 10: what is selected", () => {
  const press = (init: KeyboardEventInit) => run(() => fireEvent.keyDown(document, init));
  const selected = (onSelect: { mock: { lastCall?: unknown[] } }) =>
    (onSelect.mock.lastCall?.[0] as { id: string } | null)?.id ?? null;

  it("lets go of a topic that the filter hides, so Delete can't take it", () => {
    const props = { onChange: vi.fn(), onSelect: vi.fn() };
    const doc = baseDoc();
    const { container, rerender } = render(<FlowMindMap doc={doc} {...props} />);
    run(() => fireEvent.click(nodeEl(container, "b")));
    expect(selected(props.onSelect)).toBe("b");
    rerender(
      <FlowMindMap doc={doc} {...props} hideUnmatched litIds={new Set(["root", "a", "a1"])} />,
    );
    expect(selected(props.onSelect)).toBeNull();
    press({ key: "Delete" });
    expect(props.onChange).not.toHaveBeenCalled();
  });

  it("selects a floating topic again when its deletion is undone", () => {
    const d = baseDoc();
    d.floatingTopics = [{ id: "f", topic: "Floating", pos: { x: 0, y: 200 }, children: [] }];
    const { container, onSelect } = mount(d);
    run(() => fireEvent.click(nodeEl(container, "f")));
    press({ key: "Delete" });
    press({ key: "z", ctrlKey: true });
    expect(selected(onSelect)).toBe("f");
  });

  it("selects the topic pressed on, when ending an edit moved it from under the pointer", () => {
    const { container, onSelect } = mount(baseDoc());
    run(() => fireEvent.click(nodeEl(container, "b")));
    press({ key: "F2" });
    expect(container.querySelector("[contenteditable=true]")).not.toBeNull();
    run(() => fireEvent.pointerDown(nodeEl(container, "a"), { button: 0 }));
    run(() => fireEvent.click(container.querySelector(".react-flow__pane") as Element));
    expect(selected(onSelect)).toBe("a");
  });

  it("offers no fold on the top topic of a branch drilled into", () => {
    const { container } = mount(baseDoc(), { drillId: "a" });
    expect(nodeEl(container, "a").querySelector(".mm-collapse-toggle")).toBeNull();
    expect(mount(baseDoc()).container.querySelector(".mm-collapse-toggle")).not.toBeNull();
  });

  it("keeps the first line's indentation of an outline given to Quick add", () => {
    const { h, onChange } = mount(baseDoc());
    run(() => h.quickAdd("  One\n    Two\n  Three"));
    const added = (onChange.mock.lastCall?.[0] as MindMapDoc).root.children.slice(2);
    expect(added.map((n) => n.children.length)).toEqual([1, 0]);
  });
});

describe("round 11: filtered, drilled in, folded and other selections", () => {
  const press = (init: KeyboardEventInit) => run(() => fireEvent.keyDown(document, init));
  const last = (onChange: { mock: { lastCall?: unknown[] } }) =>
    onChange.mock.lastCall?.[0] as MindMapDoc;

  it("shows a new topic for typing, though the filter doesn't match it", () => {
    const { container } = mount(baseDoc(), {
      hideUnmatched: true,
      litIds: new Set(["root", "a", "a1"]),
    });
    run(() => fireEvent.click(nodeEl(container, "a")));
    press({ key: "Tab" });
    expect(container.querySelector("[contenteditable=true]")).not.toBeNull();
    expect(container.querySelector('.react-flow__node[data-id="b"]')).toBeNull();
  });

  it("opens the folded branch of a topic that is jumped to", () => {
    const d = baseDoc();
    d.root.children[0].collapsed = true;
    const { h, onChange, onSelect } = mount(d);
    run(() => h.focusNode("a1"));
    expect(findAnyNode(last(onChange), "a")?.collapsed).toBe(false);
    expect((onSelect.mock.lastCall?.[0] as { id: string }).id).toBe("a1");
  });

  it("says why it can't jump to a topic outside the branch drilled into, or one filtered out", () => {
    const onHint = vi.fn();
    const drilled = mount(baseDoc(), { drillId: "a", onHint });
    run(() => drilled.h.focusNode("b"));
    expect(onHint).toHaveBeenLastCalledWith(expect.stringMatching(/outside the branch/));
    const litIds = new Set(["root", "a"]);
    const filtered = mount(baseDoc(), { hideUnmatched: true, litIds, onHint });
    run(() => filtered.h.focusNode("b"));
    expect(onHint).toHaveBeenLastCalledWith(expect.stringMatching(/filter hides/));
  });

  it("deletes a selected background shape with the Delete key", () => {
    const d = baseDoc();
    d.shapes = [{ id: "s", kind: "rect", pos: { x: 0, y: 0 }, size: { w: 90, h: 60 } }];
    const { container, onChange } = mount(d);
    const shape = container.querySelector("svg:has(title) rect") as Element;
    const down = new MouseEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 });
    Object.assign(down, { isPrimary: true, pointerId: 1 });
    run(() => shape.dispatchEvent(down));
    run(() => window.dispatchEvent(new Event("pointercancel")));
    press({ key: "Delete" });
    expect(last(onChange).shapes ?? []).toEqual([]);
  });

  it("edits the topic that was double-clicked, when ending an edit moved it away", () => {
    const { container, onChange } = mount(baseDoc());
    run(() => fireEvent.click(nodeEl(container, "b")));
    press({ key: "F2" });
    const pane = container.querySelector(".react-flow__pane") as Element;
    run(() => fireEvent.pointerDown(nodeEl(container, "a"), { button: 0 }));
    run(() => fireEvent.click(pane));
    run(() => fireEvent.click(pane));
    run(() => fireEvent.doubleClick(pane));
    expect(nodeEl(container, "a").querySelector("[contenteditable=true]")).not.toBeNull();
    expect(onChange).not.toHaveBeenCalled(); // no new floating topic
  });

  it("keeps the other topics where they are drawn when one is moved in free layout", () => {
    const d = baseDoc();
    d.meta = { freeform: true };
    d.root.pos = { x: 0, y: 0 };
    const { container, onChange } = mount(d);
    run(() => fireEvent.click(nodeEl(container, "a")));
    press({ key: "ArrowDown", ctrlKey: true });
    const moved = last(onChange);
    expect(findAnyNode(moved, "a")?.pos).toBeDefined();
    expect(findAnyNode(moved, "b")?.pos).toBeDefined(); // it was stacked under "a"
    // Every topic keeps its place, also what hangs under the one that moved.
    expect(findAnyNode(moved, "a1")?.pos).toBeDefined();
  });
});

describe("round 45: quick-added topics in free layout", () => {
  it("gives each a place of its own, which adding more does not change", () => {
    const d = baseDoc();
    d.meta = { freeform: true };
    d.root.pos = { x: 0, y: 0 };
    const { h, container, onChange } = mount(d);
    const now = () => onChange.mock.lastCall?.[0] as MindMapDoc;
    run(() => h.quickAdd("One"));
    const placeOf = (topic: string) => now().root.children.find((n) => n.topic === topic)?.pos;
    const one = placeOf("One");
    expect(one).toBeDefined();
    run(() => fireEvent.click(nodeEl(container, "a")));
    run(() => h.quickAdd("Under a"));
    run(() => h.quickAdd("Under a too"));
    expect(placeOf("One")).toEqual(one);
  });
});

describe("round 12: selection, undo and folds", () => {
  const press = (init: KeyboardEventInit) => run(() => fireEvent.keyDown(document, init));
  const last = (onChange: { mock: { lastCall?: unknown[] } }) =>
    onChange.mock.lastCall?.[0] as MindMapDoc;

  it("adds a topic that the filter hides without selecting it", () => {
    const { h, onChange, onSelect } = mount(baseDoc(), {
      hideUnmatched: true,
      litIds: new Set(["root", "a", "a1"]),
    });
    run(() => h.addStickyNote());
    expect(last(onChange).floatingTopics).toHaveLength(1);
    expect(onSelect.mock.lastCall?.[0] ?? null).toBeNull();
  });

  it("Undo while a new topic is still empty takes back that topic only", () => {
    const { h, container, onChange } = mount(baseDoc());
    run(() => h.renameNode("b", "Renamed"));
    run(() => fireEvent.click(nodeEl(container, "a")));
    press({ key: "Tab" });
    const editor = container.querySelector("[contenteditable=true]") as HTMLElement;
    run(() => editor.focus());
    run(() => h.undo());
    expect(findAnyNode(last(onChange), "a")?.children).toHaveLength(1);
    expect(findAnyNode(last(onChange), "b")?.topic).toBe("Renamed");
  });

  it("undoes a new topic and its name as one step", () => {
    const { h, container, onChange } = mount(baseDoc());
    run(() => fireEvent.click(nodeEl(container, "a")));
    press({ key: "Tab" });
    const editor = container.querySelector("[contenteditable=true]") as HTMLElement;
    editor.innerHTML = "Named";
    run(() => fireEvent.blur(editor));
    expect(findAnyNode(last(onChange), "a")?.children[1].topic).toBe("Named");
    run(() => h.undo());
    expect(findAnyNode(last(onChange), "a")?.children).toHaveLength(1);
  });

  it("draws a topic for the guided walk without unfolding its branch in the map", () => {
    const d = baseDoc();
    d.root.children[0].collapsed = true;
    const onChange = vi.fn();
    const { container, rerender } = render(<FlowMindMap doc={d} onChange={onChange} />);
    const drawn = () => !!container.querySelector('.react-flow__node[data-id="a1"]');
    expect(drawn()).toBe(false);
    rerender(<FlowMindMap doc={d} onChange={onChange} revealId="a1" />);
    expect(drawn()).toBe(true);
    rerender(<FlowMindMap doc={d} onChange={onChange} />);
    expect(drawn()).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("sets the priority of every selected topic", () => {
    const { container, onChange } = mount(baseDoc());
    run(() => fireEvent.click(nodeEl(container, "a")));
    run(() => fireEvent.keyDown(document, { key: "Control", code: "ControlLeft", ctrlKey: true }));
    run(() => fireEvent.click(nodeEl(container, "b"), { ctrlKey: true }));
    press({ key: "!", code: "Digit1", ctrlKey: true, shiftKey: true });
    expect(["a", "b"].map((id) => findAnyNode(last(onChange), id)?.task?.priority)).toEqual([1, 1]);
    // So do the category rows of the action bar.
    run(() => fireEvent.click(screen.getByRole("button", { name: /^Priority, status/ })));
    expect(screen.queryByText("Mixed")).toBeNull();
    run(() => fireEvent.click(screen.getByRole("radio", { name: "Low priority" })));
    run(() => fireEvent.click(screen.getByRole("radio", { name: "Status: Green" })));
    for (const id of ["a", "b"]) {
      const node = findAnyNode(last(onChange), id);
      expect([node?.task?.priority, node?.icons]).toEqual([3, ["🟢"]]);
    }
  });

  it("takes a pause in dragging a topic's width as part of the same step", () => {
    const { container, onChange, h } = mount(baseDoc());
    run(() => fireEvent.click(nodeEl(container, "a")));
    const box = nodeEl(container, "a").querySelector("[data-export-topic]") as Element;
    run(() => fireEvent.pointerOver(box));
    const grip = container.querySelector(".mm-wrap-handle") as HTMLElement;
    grip.setPointerCapture = () => {};
    let now = Date.now();
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    const pointer = (type: string, clientX: number) =>
      run(() => fireEvent(grip, new MouseEvent(type, { bubbles: true, clientX })));
    pointer("pointerdown", 300);
    for (const clientX of [260, 220, 180]) {
      pointer("pointermove", clientX);
      now += 900;
    }
    run(() => fireEvent.pointerUp(grip));
    expect(findAnyNode(last(onChange), "a")?.style?.maxWidth).toBeTruthy();
    run(() => h.undo());
    expect(findAnyNode(last(onChange), "a")?.style?.maxWidth).toBeUndefined();
    clock.mockRestore();
  });

  it("restyles a topic that is overdue the next day", () => {
    const doc = baseDoc();
    doc.root.children[0].task = { due: todayISO() };
    doc.rules = [{ id: "r", kind: "overdue", style: { background: "#ff0000" } }];
    const { container } = mount(doc);
    const html = () => nodeEl(container, "a").innerHTML;
    expect(html()).not.toContain("rgb(255, 0, 0)");
    vi.useFakeTimers({ now: Date.now() + 864e5, toFake: ["Date"] });
    run(() => fireEvent.focus(window));
    expect(html()).toContain("rgb(255, 0, 0)");
    vi.useRealTimers();
  });
});

describe("round 13: undo, copies and free layout", () => {
  const press = (init: KeyboardEventInit) => run(() => fireEvent.keyDown(document, init));
  const last = (onChange: { mock: { lastCall?: unknown[] } }) =>
    onChange.mock.lastCall?.[0] as MindMapDoc;
  const type = (container: HTMLElement, text: string) => {
    const editor = container.querySelector("[contenteditable=true]") as HTMLElement;
    editor.innerHTML = text;
    run(() => fireEvent.blur(editor));
  };

  it("undoes a later rename of a new topic by itself", () => {
    const { h, container, onChange } = mount(baseDoc());
    run(() => fireEvent.click(nodeEl(container, "a")));
    press({ key: "Tab" });
    type(container, "foo");
    press({ key: "F2" });
    type(container, "bar");
    expect(findAnyNode(last(onChange), "a")?.children[1].topic).toBe("bar");
    run(() => h.undo());
    expect(findAnyNode(last(onChange), "a")?.children[1].topic).toBe("foo");
  });

  it("duplicates every selected topic", () => {
    const { container, onChange } = mount(baseDoc());
    run(() => fireEvent.click(nodeEl(container, "a1")));
    run(() => fireEvent.keyDown(document, { key: "Control", code: "ControlLeft", ctrlKey: true }));
    run(() => fireEvent.click(nodeEl(container, "b"), { ctrlKey: true }));
    press({ key: "d", ctrlKey: true });
    expect(findAnyNode(last(onChange), "a")?.children).toHaveLength(2);
    expect(last(onChange).root.children).toHaveLength(baseDoc().root.children.length + 1);
  });

  it("gives a new topic a place clear of the others in free layout, and keeps it on detaching", () => {
    const d = baseDoc();
    d.meta = { freeform: true };
    d.root.pos = { x: 0, y: 0 };
    const { h, container, onChange } = mount(d);
    run(() => fireEvent.click(nodeEl(container, "root")));
    press({ key: "Tab" });
    type(container, "New");
    const added = last(onChange).root.children.at(-1);
    const at = added?.pos;
    expect(at).toBeDefined();
    run(() => h.detachBranch("b"));
    const { floatingTopics } = last(onChange);
    expect(floatingTopics?.[0].pos).not.toEqual({ x: 60, y: 60 }); // the spot for lack of a better one
    expect(findAnyNode(last(onChange), added?.id ?? "")?.pos).toEqual(at);
  });
});

describe("round 14: shapes, panels and free layout", () => {
  const last = (onChange: { mock: { lastCall?: unknown[] } }) =>
    onChange.mock.lastCall?.[0] as MindMapDoc;

  it("draws shapes behind the topics, and the grips of the selected one in front", () => {
    const d = baseDoc();
    d.shapes = [{ id: "s", kind: "ellipse", pos: { x: 0, y: 0 }, size: { w: 200, h: 100 } }];
    const { container } = mount(d);
    const drawn = () => [
      ...container.querySelectorAll<SVGElement>(".react-flow__viewport-portal svg"),
    ];
    expect(drawn().map((s) => s.style.zIndex)).toEqual(["-1"]);
    run(() =>
      fireEvent.pointerDown(drawn()[0].querySelector("ellipse, path, rect") as Element, {
        button: 0,
        isPrimary: true,
      }),
    );
    expect(drawn().map((s) => s.style.zIndex)).toEqual(["-1", ""]);
    expect(drawn()[1].querySelectorAll("rect")).toHaveLength(5);
  });

  it("puts the topic text apart from the marks beside it", () => {
    const d = baseDoc();
    Object.assign(d.root.children[1], { note: "n", hyperlink: "https://x.dk" });
    const { container } = mount(d);
    expect(nodeEl(container, "b").querySelector("[data-export-topic]")?.textContent).toBe("Beta");
  });

  it("puts the sibling of a floating topic below it in free layout", () => {
    const d = baseDoc();
    d.meta = { freeform: true };
    d.root.pos = { x: 0, y: 0 };
    d.floatingTopics = [{ id: "f", topic: "F", children: [], pos: { x: -3000, y: 5000 } }];
    const { container, onChange } = mount(d);
    run(() => fireEvent.click(nodeEl(container, "f")));
    run(() => fireEvent.keyDown(document, { key: "Enter" }));
    const editor = container.querySelector("[contenteditable=true]") as HTMLElement;
    editor.innerHTML = "Next";
    run(() => fireEvent.blur(editor));
    const next = last(onChange).floatingTopics?.[1].pos;
    expect(next?.x).toBe(-3000);
    expect(next?.y).toBeGreaterThan(5000);
  });

  it("shows the note as written, with links to topics that work", () => {
    const d = baseDoc();
    d.root.children[1].note = "**Bold** [Alpha](#node=a) <img src=x onerror=alert(1)>";
    const { container, onSelect } = mount(d);
    const mark = within(nodeEl(container, "b") as HTMLElement).getByText("📝");
    run(() => fireEvent.mouseEnter(mark));
    run(() => fireEvent.mouseOver(mark));
    const peek = container.querySelector("output") as HTMLElement;
    expect(peek.querySelector("strong, b")?.textContent).toBe("Bold");
    expect(peek.querySelector("[onerror]")).toBeNull();
    run(() => fireEvent.click(peek.querySelector("a") as Element));
    expect(onSelect.mock.lastCall?.[0]?.id ?? onSelect.mock.lastCall?.[0]).toBe("a");
  });

  it("tells the panel about a line what changed on the canvas", async () => {
    const d = baseDoc();
    d.links = [{ id: "l", from: "a", to: "b", label: "old" }];
    const onSelectEdge = vi.fn();
    const { container } = mount(d, { onSelectEdge });
    run(() => fireEvent.click(container.querySelector(".react-flow__edge-interaction") as Element));
    run(() =>
      fireEvent.contextMenu(container.querySelector(".react-flow__edge-interaction") as Element),
    );
    const both = await screen.findByRole("button", { name: "Arrowheads: both" });
    run(() => fireEvent.click(both));
    expect(onSelectEdge.mock.lastCall?.[0]?.arrow).toBe("both");
  });
});

describe("round 15: free layout, shapes and relationships", () => {
  it("opens a free-layout map with every topic at its own place", () => {
    const d = baseDoc();
    d.meta = { freeform: true };
    d.root.pos = { x: 450, y: 500 };
    d.root.children[0].pos = { x: 0, y: 200 };
    const { container } = mount(d);
    const at = (id: string) => (nodeEl(container, id) as HTMLElement).style.transform;
    expect(at("root")).toBe("translate(450px,500px)");
    expect(at("a")).toBe("translate(0px,200px)");
  });

  it("treats a shape as background for a double click, a right click and a lasso", () => {
    const d = baseDoc();
    d.shapes = [{ id: "s", kind: "rect", pos: { x: 0, y: 0 }, size: { w: 200, h: 100 } }];
    const { container, onChange } = mount(d);
    const surface = container.querySelector(".mm-shape-hit") as Element;
    run(() => fireEvent.pointerDown(surface, { button: 0, isPrimary: true, shiftKey: true }));
    expect(screen.queryByRole("button", { name: /delete shape/i })).toBeNull(); // not selected
    run(() => fireEvent.contextMenu(surface));
    expect(screen.getByRole("menu")).toBeTruthy();
    run(() => fireEvent.doubleClick(surface));
    expect((onChange.mock.lastCall?.[0] as MindMapDoc).floatingTopics).toHaveLength(1);
  });

  it("has nothing to bend on a straight line", () => {
    for (const lineJumps of [undefined, true]) {
      const d = baseDoc();
      d.meta = { lineJumps };
      d.links = [{ id: "l", from: "a", to: "b" }];
      const { container, unmount } = mount(d);
      run(() =>
        fireEvent.click(container.querySelector(".react-flow__edge-interaction") as Element),
      );
      expect(screen.queryAllByLabelText("Reshape relationship")).toHaveLength(lineJumps ? 0 : 1);
      unmount();
    }
  });
});

describe("another theme", () => {
  it("recolours the branches on screen, without an edit", () => {
    const doc = baseDoc();
    const at = (id: string) => ({
      doc,
      theme: themeById(id).theme,
      onChange: noop,
      onSelect: noop,
    });
    const props = { onMapLink: noop, onDelete: noop };
    const { container, rerender } = render(<FlowMindMap {...at("light")} {...props} />);
    const look = () => nodeEl(container, "a").innerHTML;
    const light = look();
    rerender(<FlowMindMap {...at("sunset")} {...props} />);
    expect(look()).not.toBe(light);
    const sunset = look();
    cleanup();
    const fresh = render(<FlowMindMap {...at("sunset")} {...props} />);
    expect(sunset).toBe(nodeEl(fresh.container, "a").innerHTML);
  });
});
