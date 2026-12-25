// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FileButton } from "../src/design/primitives";

afterEach(cleanup);

describe("FileButton", () => {
  it("is a button the keyboard can reach, and opens the picker", () => {
    const { container } = render(<FileButton onChange={() => {}}>Attach</FileButton>);
    const input = container.querySelector("input") as HTMLInputElement;
    const open = vi.spyOn(input, "click");
    const button = screen.getByRole("button", { name: "Attach" });
    button.focus();
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    expect(open).toHaveBeenCalledOnce();
  });
});
