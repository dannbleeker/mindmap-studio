import { controlStyle } from "../ui";

/** A node on the path from the root to the selected topic. */
export interface Crumb {
  id: string;
  topic: string;
}

/** A thin location bar above the canvas showing the selected topic's path (Root › Branch › …), each
 *  crumb clickable to centre that ancestor — MindManager's breadcrumb. Always one row of the
 *  same height, whatever the path: the canvas sits below it, and must not move when the selection does. */
export function Breadcrumb({ crumbs, onPick }: { crumbs: Crumb[]; onPick: (id: string) => void }) {
  return (
    <nav
      className="mm-breadcrumb"
      aria-label="Topic path"
      style={{
        display: "flex",
        alignItems: "center",
        flexShrink: 0,
        height: 25,
        overflow: "hidden",
        gap: 2,
        padding: "0 12px",
        background: "var(--ed-card)",
        borderBottom: "1px solid var(--ed-border)",
        fontSize: 12,
        color: "var(--ed-ink2)",
      }}
    >
      {crumbs.map((c, i) => {
        const last = i === crumbs.length - 1;
        return (
          <span
            key={c.id}
            // A long path shortens its ancestors first; the selected topic keeps its name.
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 2,
              minWidth: 0,
              flexShrink: last ? 0 : 1,
            }}
          >
            {i > 0 && <span style={{ opacity: 0.5 }}>›</span>}
            <button
              type="button"
              onClick={() => onPick(c.id)}
              title={last ? c.topic || "(untitled)" : `Go to “${c.topic || "(untitled)"}”`}
              aria-current={last ? "true" : undefined}
              style={{
                ...controlStyle,
                border: "none",
                background: "transparent",
                padding: "1px 4px",
                fontSize: 12,
                maxWidth: 200,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                fontWeight: last ? 700 : 400,
                color: last ? "var(--ed-ink)" : "var(--ed-ink2)",
                cursor: "pointer",
              }}
            >
              {c.topic || "(untitled)"}
            </button>
          </span>
        );
      })}
    </nav>
  );
}
