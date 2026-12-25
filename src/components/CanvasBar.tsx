import type { ReactNode } from "react";
import { controlStyle } from "../ui";

/** The line above the canvas that says why part of the map is faded or left out, and the button that ends it. */
export function CanvasBar({
  tone,
  action,
  onAction,
  children,
}: {
  tone: "info" | "success";
  action: string;
  onAction: () => void;
  children: ReactNode;
}) {
  return (
    <div
      className="mm-bar"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 10,
        padding: "4px 12px",
        background: `var(--ed-toast-${tone}-bg)`,
        borderBottom: "1px solid var(--ed-toast-border)",
        fontSize: 13,
        color: "var(--ed-toast-ink)",
      }}
    >
      <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{children}</span>
      <button
        type="button"
        data-to-map
        onClick={onAction}
        style={{ ...controlStyle, padding: "1px 8px", fontSize: 12, flexShrink: 0 }}
      >
        {action}
      </button>
    </div>
  );
}
