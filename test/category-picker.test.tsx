// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CategoryPicker, type CategoryPickerProps } from "../src/components/CategoryPicker";

// CategoryPicker (#196): Priority / Status / Mood / Vote rows, one value each. Each row is a radio group
// (a topic holds at most one value per category); a ✕ clears it; in a multi-selection a value on only
// some topics is dashed and the row says "Mixed".

function setup(over: Partial<CategoryPickerProps> = {}) {
  const props: CategoryPickerProps = {
    priority: undefined,
    onPriority: vi.fn(),
    active: [],
    onMarker: vi.fn(),
    ...over,
  };
  render(<CategoryPicker {...props} />);
  return props;
}
const row = (name: string) => screen.getByRole("radiogroup", { name });

describe("CategoryPicker", () => {
  it("renders one radio group per category, each choice a radio", () => {
    setup();
    for (const name of ["Priority", "Status", "Mood", "Vote"]) {
      expect(row(name)).toBeTruthy();
    }
    expect(within(row("Status")).getAllByRole("radio")).toHaveLength(6);
    expect(within(row("Mood")).getAllByRole("radio")).toHaveLength(3);
    expect(within(row("Vote")).getAllByRole("radio")).toHaveLength(2);
  });

  it("marks the topic's value as checked, and only that one", () => {
    setup({ active: ["🟡", "⭐"], priority: 2 });
    const checked = within(row("Status"))
      .getAllByRole("radio")
      .filter((r) => r.getAttribute("aria-checked") === "true");
    expect(checked.map((r) => r.getAttribute("aria-label"))).toEqual(["Status: Yellow"]);
    expect(screen.getByRole("radio", { name: "Med priority" }).getAttribute("aria-checked")).toBe(
      "true",
    );
  });

  it("sets a marker in its category, and a priority", () => {
    const p = setup();
    fireEvent.click(screen.getByRole("radio", { name: "Mood: Sad" }));
    expect(p.onMarker).toHaveBeenCalledWith("mood", "🙁");
    fireEvent.click(screen.getByRole("radio", { name: "High priority" }));
    expect(p.onPriority).toHaveBeenCalledWith(1);
  });

  it("clears a category with its ✕, which is disabled when the row is empty", () => {
    const p = setup({ active: ["👍"] });
    expect(
      (screen.getByRole("button", { name: "Clear Status" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Clear Vote" }));
    expect(p.onMarker).toHaveBeenCalledWith("vote", undefined);
    // Every row has one, Mood and Vote included.
    for (const c of ["Priority", "Status", "Mood", "Vote"]) {
      expect(screen.getByRole("button", { name: `Clear ${c}` })).toBeTruthy();
    }
  });

  it("shows High / Med / Low, with 4–9 behind More (open when one is in use)", () => {
    setup();
    expect(within(row("Priority")).getAllByRole("radio")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(within(row("Priority")).getAllByRole("radio")).toHaveLength(9);
    expect(screen.getByRole("button", { name: "Fewer" })).toBeTruthy();
  });

  it("opens the 4–9 levels when the topic's priority is one of them", () => {
    setup({ priority: 6 });
    expect(within(row("Priority")).getAllByRole("radio")).toHaveLength(9);
    expect(screen.getByRole("radio", { name: "6 priority" }).getAttribute("aria-checked")).toBe(
      "true",
    );
  });

  it("shows a value on only some topics as partial, with a Mixed hint, and sets it on all", () => {
    const p = setup({ active: ["🟢"], partial: ["🔴"] });
    const some = screen.getByRole("radio", { name: /Red is on some selected topics/ });
    expect(some.getAttribute("aria-checked")).toBe("false");
    expect(within(row("Status").parentElement as HTMLElement).getByText("Mixed")).toBeTruthy();
    fireEvent.click(some);
    expect(p.onMarker).toHaveBeenCalledWith("status", "🔴");
  });

  it("shows no value checked and a Mixed hint when the selection differs in priority", () => {
    setup({ priority: 1, priorityMixed: true });
    expect(screen.getByRole("radio", { name: "High priority" }).getAttribute("aria-checked")).toBe(
      "false",
    );
    expect(screen.getAllByText("Mixed").length).toBeGreaterThan(0);
  });

  it("moves focus between a row's choices with the arrow keys, wrapping", () => {
    setup();
    const radios = within(row("Vote")).getAllByRole("radio");
    radios[0].focus();
    fireEvent.keyDown(row("Vote"), { key: "ArrowRight" });
    expect(document.activeElement).toBe(radios[1]);
    fireEvent.keyDown(row("Vote"), { key: "ArrowRight" });
    expect(document.activeElement).toBe(radios[0]);
    fireEvent.keyDown(row("Vote"), { key: "ArrowLeft" });
    expect(document.activeElement).toBe(radios[1]);
    fireEvent.keyDown(row("Vote"), { key: "Home" });
    expect(document.activeElement).toBe(radios[0]);
    fireEvent.keyDown(row("Vote"), { key: "End" });
    expect(document.activeElement).toBe(radios[1]);
  });
});
