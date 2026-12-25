// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Trash } from "../src/components/start/sections/Trash";
import type { StartContext } from "../src/components/start/types";

// The Trash section over a mocked store: empty state + restore / delete-forever / empty-trash wiring.

const restoreMapFromTrash = vi.fn();
const deleteMap = vi.fn();
const emptyTrash = vi.fn();
let trash: { id: string; title: string; trashedAt: number }[] = [];

vi.mock("../src/components/start/useLibrary", () => ({
  useTrashMaps: () => trash,
}));
vi.mock("../src/store/mapStore", () => ({
  restoreMapFromTrash: (id: string) => restoreMapFromTrash(id),
  deleteMap: (id: string) => deleteMap(id),
  emptyTrash: () => emptyTrash(),
}));

const mkCtx = (over: Partial<StartContext> = {}): StartContext => ({
  onOpen: vi.fn(),
  onImportFiles: vi.fn(),
  go: vi.fn(),
  libraryRev: 0,
  onLibraryChange: vi.fn(),
  ...over,
});

describe("Trash section", () => {
  it("shows the empty state when nothing is trashed", () => {
    trash = [];
    render(<Trash ctx={mkCtx()} />);
    expect(screen.getByText(/Trash is empty/i)).toBeTruthy();
  });

  it("lists trashed maps and wires restore / delete-forever / empty (each refreshes the library)", async () => {
    trash = [{ id: "a", title: "Gone", trashedAt: 1 }];
    const onLibraryChange = vi.fn();
    render(<Trash ctx={mkCtx({ onLibraryChange })} />);
    expect(screen.getByText("Gone")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Restore: Gone" }));
    expect(restoreMapFromTrash).toHaveBeenCalledWith("a");
    // Both permanent deletes ask first, and Cancel leaves everything.
    const press = (name: RegExp) => {
      const buttons = screen.getAllByRole("button", { name, hidden: true });
      return userEvent.click(buttons[buttons.length - 1]); // the dialog's, once it is open
    };
    await press(/^Delete forever/);
    await press(/^Cancel/);
    expect(deleteMap).not.toHaveBeenCalled();
    await press(/^Delete forever/);
    await press(/^Delete forever/);
    expect(deleteMap).toHaveBeenCalledWith("a");
    await press(/^Empty Trash/);
    expect(emptyTrash).not.toHaveBeenCalled();
    await press(/^Empty Trash/);
    expect(emptyTrash).toHaveBeenCalled();

    expect(onLibraryChange).toHaveBeenCalledTimes(3); // every action refreshes the library
  });
});
