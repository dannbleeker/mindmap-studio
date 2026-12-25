import { useEffect, useRef, useState } from "react";
import { controlStyle } from "./ui";

// A tiny timeboxing widget for brainstorming sessions: pick a preset, count down, get a clear
// "time's up" cue. Self-contained (no model, no persistence) — purely a focus aid in the toolbar.

const PRESETS = [3, 5, 10, 15];

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** The toolbar goes away on the Start screen. The timer picks up from here when it is back. */
let last = { left: 0, running: false, finished: false, endsAt: 0 };

export function BrainstormTimer() {
  const [open, setOpen] = useState(false);
  const [left, setLeft] = useState(last.left);
  const [running, setRunning] = useState(last.running);
  const [finished, setFinished] = useState(last.finished);
  const boxRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  /** When the running timer ends. Read off the clock, not counted: a hidden tab gets few ticks. */
  const [endsAt, setEndsAt] = useState(last.endsAt);
  useEffect(() => {
    last = { left, running, finished, endsAt };
  }, [left, running, finished, endsAt]);

  useEffect(() => {
    if (!open) return;
    const onPress = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPress, true);
    return () => document.removeEventListener("pointerdown", onPress, true);
  }, [open]);

  useEffect(() => {
    if (!running) return;
    const tick = () => {
      const s = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      setLeft(s);
      if (s > 0) return;
      setRunning(false);
      setFinished(true);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [running, endsAt]);

  const run = (seconds: number) => {
    setLeft(seconds);
    setEndsAt(Date.now() + seconds * 1000);
    setRunning(true);
  };
  const start = (min: number) => {
    setFinished(false);
    run(min * 60);
    setOpen(false);
    buttonRef.current?.focus();
  };
  const reset = () => {
    setRunning(false);
    setFinished(false);
    setLeft(0);
    buttonRef.current?.focus(); // the button pressed goes away
  };

  const label = finished ? "⏱ Time's up!" : left > 0 ? `⏱ ${mmss(left)}` : "⏱ Timer";

  return (
    <div
      ref={boxRef}
      style={{ position: "relative", display: "inline-block" }}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.stopPropagation(); // it closes this and nothing else
        setOpen(false);
        buttonRef.current?.focus();
      }}
    >
      <button
        ref={buttonRef}
        aria-expanded={open}
        type="button"
        onClick={() => setOpen((o) => !o)}
        title="Brainstorm timer — timebox an idea sprint"
        style={{
          ...controlStyle,
          fontVariantNumeric: "tabular-nums",
          // Idle keeps the themed controlStyle colours; running/finished tint via the toast tokens
          // so the states stay readable under dark chrome and high contrast.
          ...(finished
            ? {
                background: "var(--ed-toast-error-bg)",
                color: "var(--ed-toast-error-ink)",
                border: "1px solid var(--ed-toast-error-border)",
              }
            : running
              ? { background: "var(--ed-toast-success-bg)" }
              : undefined),
        }}
      >
        {label}
      </button>
      <span className="mm-sr-only" aria-live="polite">
        {finished ? "Time's up!" : ""}
      </span>
      {open && (
        <div
          style={{
            position: "absolute",
            top: "calc(100% + 4px)",
            right: 0, // it is the last in its row
            zIndex: 20,
            background: "var(--ed-card)",
            border: "1px solid var(--ed-border)",
            borderRadius: 8,
            boxShadow: "0 4px 14px rgba(0,0,0,0.15)",
            padding: 8,
            display: "flex",
            gap: 4,
            alignItems: "center",
          }}
        >
          {PRESETS.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => start(m)}
              style={{ ...controlStyle, padding: "2px 8px", fontSize: 12 }}
            >
              {m}m
            </button>
          ))}
          {running ? (
            <button
              type="button"
              onClick={() => setRunning(false)}
              style={{ ...controlStyle, padding: "2px 8px", fontSize: 12 }}
            >
              Pause
            </button>
          ) : left > 0 && !finished ? (
            <button
              type="button"
              onClick={() => run(left)}
              style={{ ...controlStyle, padding: "2px 8px", fontSize: 12 }}
            >
              Resume
            </button>
          ) : null}
          {(left > 0 || finished) && (
            <button
              type="button"
              onClick={reset}
              style={{ ...controlStyle, padding: "2px 8px", fontSize: 12 }}
            >
              Reset
            </button>
          )}
        </div>
      )}
    </div>
  );
}
