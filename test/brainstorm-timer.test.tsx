// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BrainstormTimer } from "../src/BrainstormTimer";

// BrainstormTimer — a self-contained timebox widget. Fake timers drive the countdown; fireEvent
// (sync) avoids the userEvent+fake-timer interplay. Covers open → pick preset → tick → finish, and
// the pause/reset controls.

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  // The timer outlives its button, so leave it at rest for the next test.
  cleanup();
  render(<BrainstormTimer />);
  fireEvent.click(screen.getByRole("button", { expanded: false }));
  const reset = screen.queryByRole("button", { name: /reset/i });
  if (reset) fireEvent.click(reset);
  cleanup();
  vi.useRealTimers();
});

describe("BrainstormTimer", () => {
  it("starts at idle and opens a preset menu", () => {
    render(<BrainstormTimer />);
    expect(screen.getByRole("button", { name: /timer/i })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /timer/i }));
    for (const m of ["3m", "5m", "10m", "15m"]) {
      expect(screen.getByRole("button", { name: m })).toBeTruthy();
    }
  });

  it("counts down after picking a preset and announces time's up", () => {
    render(<BrainstormTimer />);
    fireEvent.click(screen.getByRole("button", { name: /timer/i }));
    fireEvent.click(screen.getByRole("button", { name: "3m" }));
    expect(screen.getByRole("button", { name: /3:00/ })).toBeTruthy();
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByRole("button", { name: /2:59/ })).toBeTruthy();
    act(() => vi.advanceTimersByTime(3 * 60 * 1000));
    expect(screen.getByRole("button", { name: /time's up/i })).toBeTruthy();
  });

  it("keeps to the clock when the tab gets few ticks", () => {
    render(<BrainstormTimer />);
    fireEvent.click(screen.getByRole("button", { name: /timer/i }));
    fireEvent.click(screen.getByRole("button", { name: "3m" }));
    vi.setSystemTime(Date.now() + 100_000); // time passes without a tick, as in a throttled tab
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByRole("button", { name: /1:19/ })).toBeTruthy();
  });

  it("pauses and resets a running timer", () => {
    render(<BrainstormTimer />);
    fireEvent.click(screen.getByRole("button", { name: /timer/i }));
    fireEvent.click(screen.getByRole("button", { name: "5m" }));
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.getByRole("button", { name: /4:58/ })).toBeTruthy();
    // reopen the menu and pause (the menu stays open, so Reset is then visible without reopening)
    fireEvent.click(screen.getByRole("button", { name: /4:58/ }));
    fireEvent.click(screen.getByRole("button", { name: /pause/i }));
    act(() => vi.advanceTimersByTime(5000)); // paused → no further countdown
    expect(screen.getByRole("button", { name: /4:58/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /reset/i }));
    // Reset is gone with the time it reset; the keyboard stays with the timer.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /timer/i }));
  });

  it("closes its menu on Escape and on a press elsewhere", () => {
    render(<BrainstormTimer />);
    const button = screen.getByRole("button", { name: /timer/i });
    fireEvent.click(button);
    fireEvent.keyDown(screen.getByRole("button", { name: "3m" }), { key: "Escape" });
    expect(screen.queryByRole("button", { name: "3m" })).toBeNull();
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("button", { name: "3m" })).toBeNull();
  });

  it("keeps running while the toolbar is away", () => {
    const { unmount } = render(<BrainstormTimer />);
    fireEvent.click(screen.getByRole("button", { name: /timer/i }));
    fireEvent.click(screen.getByRole("button", { name: "3m" }));
    unmount();
    vi.setSystemTime(Date.now() + 60_000);
    render(<BrainstormTimer />);
    expect(screen.getByRole("button", { name: /2:00/ })).toBeTruthy();
  });
});
