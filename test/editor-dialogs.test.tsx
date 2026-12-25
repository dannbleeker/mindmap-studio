// @vitest-environment jsdom
//
// DialogHost renders the editor's themed prompt/confirm (editorPrompt / editorConfirm), the drop-in
// replacement for the native window.prompt/confirm on the canvas + panels. The helpers are imperative
// and promise-based, so each test awaits the resolved value after driving the dialog.
//
// The request is fired INSIDE act() on purpose — don't unwrap it. editorPrompt/editorConfirm reach a
// module singleton to setState from outside React's event system, so with no act boundary the render
// AND the <Dialog> mount effect that calls showModal() land in later, unawaited scheduler tasks. Until
// showModal() sets [open], the UA stylesheet holds the whole <dialog> at display:none, so *byRole —
// which filters inaccessible nodes — cannot see the buttons even though they are in the DOM (and get
// printed in the failure dump, giving a baffling "can't find the button that's right there"). That is
// a real flake: it hit `resolves true on confirm` under a full-suite coverage run, and reproduces on
// demand under CPU load, because findBy*'s 1s waitFor budget is wall-clock and independent of the
// config's testTimeout. act() flushes the render and the effect, so the controls below are queried
// synchronously with getBy* — nothing polls and there is no timeout to race.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { Dialog } from "../src/components/Dialog";
import { DialogHost, editorConfirm, editorPrompt } from "../src/components/editorDialogs";

afterEach(cleanup);

describe("editor dialogs", () => {
  it("opens the native dialog, so role queries can see its controls", async () => {
    render(<DialogHost />);
    let result!: Promise<boolean>;
    await act(async () => {
      result = editorConfirm({ title: "Delete this relationship?" });
    });
    // Guards the header's display:none trap directly: assert the dialog is OPEN rather than let a
    // regression here surface as an unrelated-looking "button not found" in every test in this file.
    const dialog = document.querySelector("dialog");
    expect(dialog?.open).toBe(true);
    expect(screen.getByRole("dialog", { name: "Delete this relationship?" })).toBe(dialog);
    await act(async () => {
      screen.getByRole("button", { name: "Cancel" }).click();
    });
    expect(await result).toBe(false);
  });

  it("editorConfirm resolves true on confirm", async () => {
    const u = userEvent.setup();
    render(<DialogHost />);
    let result!: Promise<boolean>;
    await act(async () => {
      result = editorConfirm({ title: "Delete this relationship?", confirmText: "Delete" });
    });
    await u.click(screen.getByRole("button", { name: "Delete" }));
    expect(await result).toBe(true);
  });

  it("editorConfirm resolves false on cancel", async () => {
    const u = userEvent.setup();
    render(<DialogHost />);
    let result!: Promise<boolean>;
    await act(async () => {
      result = editorConfirm({ title: "Delete this relationship?" });
    });
    await u.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await result).toBe(false);
  });

  it("editorPrompt resolves the entered text, seeded with the default value", async () => {
    const u = userEvent.setup();
    render(<DialogHost />);
    let result!: Promise<string | null>;
    await act(async () => {
      result = editorPrompt({ title: "Summary label", defaultValue: "Risks" });
    });
    const input = screen.getByRole("textbox", { name: "Summary label" }) as HTMLInputElement;
    expect(input.value).toBe("Risks"); // seeded from defaultValue
    await u.clear(input);
    await u.type(input, "Opportunities");
    await u.click(screen.getByRole("button", { name: "OK" }));
    expect(await result).toBe("Opportunities");
  });

  it("editorPrompt resolves null on cancel", async () => {
    const u = userEvent.setup();
    render(<DialogHost />);
    let result!: Promise<string | null>;
    await act(async () => {
      result = editorPrompt({ title: "Name this view" });
    });
    screen.getByRole("textbox", { name: "Name this view" });
    await u.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await result).toBeNull();
  });
});

it("a press inside that ends on the backdrop, as when selecting text, keeps the dialog", async () => {
  render(<DialogHost />);
  let result!: Promise<string | null>;
  await act(async () => {
    result = editorPrompt({ title: "Name" });
  });
  const dialog = document.querySelector("dialog") as HTMLDialogElement;
  const outside = { clientX: -5, clientY: -5 };
  act(() => {
    fireEvent.pointerDown(screen.getByRole("textbox"));
    fireEvent.click(dialog, outside);
  });
  expect(dialog.open).toBe(true);
  await act(async () => {
    fireEvent.pointerDown(dialog, outside);
    fireEvent.click(dialog, outside);
  });
  expect(await result).toBeNull();
});

describe("what a dialog hands back", () => {
  it("keeps Enter to itself: the field that gets the focus back would type it", async () => {
    render(<DialogHost />);
    let result!: Promise<string | null>;
    await act(async () => {
      result = editorPrompt({ title: "Insert link", label: "Link URL" });
    });
    const field = screen.getByLabelText("Link URL");
    fireEvent.change(field, { target: { value: "x.dk" } });
    let goesOn = true;
    await act(async () => {
      goesOn = fireEvent.keyDown(field, { key: "Enter" });
    });
    expect(goesOn).toBe(false);
    expect(await result).toBe("x.dk");
  });

  it("has the field of a second question at the ready, also after a click on OK", async () => {
    render(<DialogHost />);
    let second!: Promise<string | null>;
    await act(async () => {
      void editorPrompt({ title: "Link" }).then(() => {
        second = editorPrompt({ title: "Not that one", label: "Again", defaultValue: "foo:x" });
      });
    });
    const ok = screen.getByRole("button", { name: "OK" });
    ok.focus();
    await act(async () => ok.click());
    expect(document.activeElement).toBe(screen.getByLabelText("Again"));
    await act(async () => screen.getByRole("button", { name: "Cancel" }).click());
    expect(await second).toBeNull();
  });

  it("gives the focus back when it is taken away while open", () => {
    const { rerender } = render(<button type="button">Rename</button>);
    const opener = screen.getByRole("button", { name: "Rename" });
    opener.focus();
    const page = (open: boolean) => (
      <>
        <button type="button">Rename</button>
        {open ? (
          <Dialog open onClose={() => {}} ariaLabel="New name">
            <input aria-label="Name" />
          </Dialog>
        ) : null}
      </>
    );
    rerender(page(true));
    screen.getByRole("button", { name: "Rename" }).focus();
    rerender(page(false));
    rerender(page(true));
    screen.getByLabelText("Name").focus();
    rerender(page(false));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Rename" }));
  });
});
