// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Kanban } from "../src/Kanban";
import type { MindMapDoc } from "../src/model/types";

// Kanban — the board overlay. Renders columns from buildBoard(doc, source); the header selector picks
// the column source (tags / a marker group / schedule dates). Clicking a card jumps to that topic; the
// close button dismisses the board; dragging a card to another column re-files the topic per the source.

/** A minimal DataTransfer stand-in (jsdom's drag events don't carry one) shared across a drag. */
function fakeDataTransfer() {
  const store = new Map<string, string>();
  return {
    setData: (t: string, v: string) => store.set(t, v),
    getData: (t: string) => store.get(t) ?? "",
    types: ["application/x-mm-card"],
    dropEffect: "",
    effectAllowed: "",
  };
}

const doc: MindMapDoc = {
  schemaVersion: 1,
  id: "d",
  title: "Board doc",
  root: {
    id: "root",
    topic: "Root",
    children: [
      {
        id: "a",
        topic: "Task A",
        tags: ["work"],
        icons: ["🔴"],
        task: { progress: 0.5, due: "2026-01-01" },
        children: [],
      },
      { id: "b", topic: "Idea B", children: [] },
    ],
  },
};

function setup(over: Partial<Parameters<typeof Kanban>[0]> = {}) {
  const props = {
    doc,
    onPick: vi.fn(),
    onRetag: vi.fn(),
    onSetMarkers: vi.fn(),
    onSetPriority: vi.fn(),
    onSetDue: vi.fn(),
    onClose: vi.fn(),
    ...over,
  };
  render(<Kanban {...props} />);
  return props;
}

describe("Kanban board", () => {
  it("renders a column per tag plus an Untagged column (default source)", () => {
    setup();
    expect(screen.getByText("work")).toBeTruthy();
    expect(screen.getByText("Untagged")).toBeTruthy();
    expect(screen.getByText("Task A")).toBeTruthy();
    expect(screen.getByText("Idea B")).toBeTruthy();
  });

  it("jumps to a topic when its card is clicked", async () => {
    const p = setup();
    await userEvent.click(screen.getByText("Task A"));
    expect(p.onPick).toHaveBeenCalledWith("a");
  });

  it("closes via the close button", async () => {
    const p = setup();
    await userEvent.click(screen.getByRole("button", { name: /close board/i }));
    expect(p.onClose).toHaveBeenCalledTimes(1);
  });

  it("re-tags a topic when its card is dropped on another column (tag source)", () => {
    const p = setup();
    const dt = fakeDataTransfer();
    fireEvent.dragStart(screen.getByText("Task A").closest("button") as HTMLElement, {
      dataTransfer: dt,
    });
    const untaggedColumn = screen.getByText("Untagged").parentElement as HTMLElement;
    fireEvent.drop(untaggedColumn, { dataTransfer: dt });
    // Dropped on Untagged → the "work" tag is removed, leaving no tags.
    expect(p.onRetag).toHaveBeenCalledWith("a", []);
  });

  it("replaces the tag of the column the card was dragged from, not the card's first tag", () => {
    // A multi-tagged topic has a card in each tag's column. Dragging the one in "next" to "later" must
    // swap next → later and keep "now" (it used to drop the first tag, "now", instead).
    const multi: MindMapDoc = {
      schemaVersion: 1,
      id: "m",
      title: "Multi",
      root: {
        id: "root",
        topic: "Root",
        tags: ["later"],
        children: [{ id: "t", topic: "Multi task", tags: ["now", "next"], children: [] }],
      },
    };
    const p = setup({ doc: multi });
    const column = (tag: string) =>
      screen.getAllByText(tag).find((el) => el.parentElement?.querySelector("button"))
        ?.parentElement as HTMLElement;
    const dt = fakeDataTransfer();
    const nextCard = column("next").querySelector("button") as HTMLElement;
    fireEvent.dragStart(nextCard, { dataTransfer: dt });
    fireEvent.drop(column("later"), { dataTransfer: dt });
    expect(p.onRetag).toHaveBeenCalledWith("t", ["now", "later"]);
  });

  it("does nothing when a card is dropped back on its own column", async () => {
    const p = setup();
    const dt = fakeDataTransfer();
    fireEvent.dragStart(screen.getByText("Task A").closest("button") as HTMLElement, {
      dataTransfer: dt,
    });
    fireEvent.drop(screen.getByText("work").parentElement as HTMLElement, { dataTransfer: dt });
    expect(p.onRetag).not.toHaveBeenCalled();
    // Same on the schedule board, where a same-column drop used to re-date the task.
    await userEvent.selectOptions(screen.getByLabelText("Group the board by"), "schedule");
    fireEvent.dragStart(screen.getByText("Idea B").closest("button") as HTMLElement, {
      dataTransfer: dt,
    });
    fireEvent.drop(screen.getByText("Unscheduled").parentElement as HTMLElement, {
      dataTransfer: dt,
    });
    expect(p.onSetDue).not.toHaveBeenCalled();
  });

  it("ignores a malformed card payload instead of throwing", () => {
    const p = setup();
    const column = screen.getByText("Untagged").parentElement as HTMLElement;
    for (const raw of [
      "{not json",
      "null",
      '{"id":"a"}',
      '{"id":1,"from":"","tags":[],"icons":[]}',
    ]) {
      const dt = fakeDataTransfer();
      dt.setData("application/x-mm-card", raw);
      expect(() => fireEvent.drop(column, { dataTransfer: dt })).not.toThrow();
    }
    expect(p.onRetag).not.toHaveBeenCalled();
  });

  it("switches the column source to a marker group and re-marks on drop (item 4)", async () => {
    const p = setup();
    await userEvent.selectOptions(screen.getByLabelText("Group the board by"), "marker:status");
    // Status columns appear (red is where Task A lives), plus a None column.
    const dt = fakeDataTransfer();
    fireEvent.dragStart(screen.getByText("Task A").closest("button") as HTMLElement, {
      dataTransfer: dt,
    });
    // Drop onto the "None" column (label "None") → clears the status marker.
    const noneColumn = screen.getByText("None").parentElement as HTMLElement;
    fireEvent.drop(noneColumn, { dataTransfer: dt });
    expect(p.onSetMarkers).toHaveBeenCalledWith("a", []); // 🔴 removed, no other markers
  });

  it("groups by priority and sets the task priority on drop", async () => {
    const prioritized: MindMapDoc = {
      ...doc,
      root: {
        ...doc.root,
        children: [
          ...doc.root.children,
          { id: "c", topic: "Urgent C", task: { priority: 2 }, children: [] },
        ],
      },
    };
    const p = setup({ doc: prioritized });
    await userEvent.selectOptions(screen.getByLabelText("Group the board by"), "priority");
    // Each case is its own drag, starting from the card's real column.
    const drag = (topic: string, column: string) => {
      const dt = fakeDataTransfer();
      fireEvent.dragStart(screen.getByText(topic).closest("button") as HTMLElement, {
        dataTransfer: dt,
      });
      fireEvent.drop(screen.getByText(column).parentElement as HTMLElement, { dataTransfer: dt });
    };
    drag("Idea B", "1 (High)"); // No priority → High sets it
    expect(p.onSetPriority).toHaveBeenLastCalledWith("b", 1);
    drag("Urgent C", "No priority"); // Med → No priority clears it
    expect(p.onSetPriority).toHaveBeenLastCalledWith("c", undefined);
    expect(p.onSetMarkers).not.toHaveBeenCalled();
  });

  it("switches to schedule and sets a due date on drop (item 5)", async () => {
    const p = setup();
    await userEvent.selectOptions(screen.getByLabelText("Group the board by"), "schedule");
    const dt = fakeDataTransfer();
    fireEvent.dragStart(screen.getByText("Idea B").closest("button") as HTMLElement, {
      dataTransfer: dt,
    });
    // Drop onto the "Today" column → writes a due date (exact date depends on today; just assert it ran).
    const todayColumn = screen.getByText("Today").parentElement as HTMLElement;
    fireEvent.drop(todayColumn, { dataTransfer: dt });
    expect(p.onSetDue).toHaveBeenCalledWith("b", expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
  });
});

describe("a finished task on the schedule board", () => {
  it("keeps its date when it is dropped on another column", async () => {
    const done = structuredClone(doc);
    done.root.children[0].task = { progress: 1, due: "2026-01-01" };
    const p = setup({ doc: done });
    await userEvent.selectOptions(screen.getByRole("combobox"), "schedule");
    const dataTransfer = fakeDataTransfer();
    fireEvent.dragStart(screen.getByText("Task A"), { dataTransfer });
    fireEvent.drop(screen.getByText("Today"), { dataTransfer });
    expect(p.onSetDue).not.toHaveBeenCalled();
    fireEvent.dragStart(screen.getByText("Idea B"), { dataTransfer });
    fireEvent.drop(screen.getByText("Today"), { dataTransfer });
    expect(p.onSetDue).toHaveBeenCalledTimes(1);
  });
});
