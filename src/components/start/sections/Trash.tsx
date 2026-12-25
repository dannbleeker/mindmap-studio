import { useState } from "react";
import { t } from "../../../i18n/registry";
import "../messages";
import { deleteMap, emptyTrash, restoreMapFromTrash } from "../../../store/mapStore";
import { DeleteDialog } from "../MapDialogs";
import { change } from "../mapActions";
import type { StartContext } from "../types";
import { useTrashMaps } from "../useLibrary";

// The Trash: soft-deleted maps, recoverable until permanently removed. Restore puts a map back in the
// library; "Delete forever" / "Empty Trash" are the only permanent deletes (they drop the map + its
// version history + disk-file binding), so both ask first. Reads the store directly, like the other library sections.

export function Trash({ ctx }: { ctx: StartContext }) {
  const entries = useTrashMaps(ctx.libraryRev);
  /** What is about to be deleted for good: one map, or all of them. */
  const [doomed, setDoomed] = useState<{ id: string; title: string } | "all" | null>(null);
  const restore = async (id: string) => {
    await change(ctx, restoreMapFromTrash(id));
  };
  const purge = async () => {
    setDoomed(null);
    if (doomed) await change(ctx, doomed === "all" ? emptyTrash() : deleteMap(doomed.id));
  };

  return (
    <div className="st-content">
      <section>
        <h2 className="st-section-title">{t("start.trash")}</h2>
        <p className="st-section-sub">{t("start.trashBlurb")}</p>
      </section>
      {entries.length === 0 ? (
        <p style={{ color: "var(--st-muted)" }}>{t("start.trashIsEmpty")}</p>
      ) : (
        <section>
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 10 }}>
            <button
              type="button"
              className="st-btn"
              onClick={() => setDoomed("all")}
              style={{ color: "var(--st-danger)" }}
            >
              {t("start.emptyTrashCount", { n: entries.length })}
            </button>
          </div>
          <ul
            style={{
              listStyle: "none",
              margin: 0,
              padding: 0,
              display: "grid",
              gridTemplateColumns: "minmax(0, 1fr)", // or the longest title sets the width of them all
              gap: 6,
            }}
          >
            {entries.map((e) => (
              <li
                key={e.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "8px 12px",
                  border: "1px solid var(--st-border, #e2e0d8)",
                  borderRadius: 8,
                }}
              >
                <span
                  style={{
                    flex: 1,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {e.title || t("common.untitled")}
                </span>
                <button
                  type="button"
                  className="st-btn"
                  aria-label={t("start.restoreNamed", { name: e.title || t("common.untitled") })}
                  onClick={() => restore(e.id)}
                >
                  {t("common.restore")}
                </button>
                <button
                  type="button"
                  className="st-btn"
                  aria-label={t("start.deleteForeverNamed", {
                    name: e.title || t("common.untitled"),
                  })}
                  onClick={() => setDoomed(e)}
                  style={{ color: "var(--st-danger)" }}
                >
                  {t("start.deleteForever")}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {doomed ? (
        <DeleteDialog
          heading={doomed === "all" ? t("start.emptyTrash") : t("start.deleteForever")}
          body={
            doomed === "all"
              ? t("start.emptyTrashConfirm", { n: entries.length })
              : t("start.deleteForeverConfirm", { name: doomed.title || t("common.untitled") })
          }
          action={doomed === "all" ? t("start.emptyTrash") : t("start.deleteForever")}
          onClose={() => setDoomed(null)}
          onConfirm={purge}
        />
      ) : null}
    </div>
  );
}
