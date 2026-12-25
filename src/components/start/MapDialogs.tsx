import { t } from "../../i18n/registry";
import "./messages";
import { useRef, useState } from "react";
import { colors, typeScale } from "../../design/tokens";
import { createFolder, moveMapToFolder, softDeleteMap } from "../../store/mapStore";
import { Dialog } from "../Dialog";
import { change, renameMapTitle } from "./mapActions";
import { useFolders } from "./useLibrary";

// The themed rename + delete-confirm dialogs for a library map — replacing the jarring native
// window.prompt / window.confirm (which ignore the app theme and, in some PWAs, return null silently).
// StartScreen owns the `pending` state (set by the MapCard kebab via StartContext) and renders this; on
// confirm we run the store op and refresh. Styled with the --st-* tokens so it follows the Start theme
// (the editor Dialog's --ed-* fallbacks would be light-only here).

export type PendingMapAction =
  | { kind: "rename"; id: string; title: string }
  | { kind: "delete"; id: string; title: string }
  | { kind: "move"; id: string; title: string }
  | null;

export const SURFACE = {
  background: "var(--st-card)",
  color: "var(--st-ink)",
  boxShadow: "var(--st-shadow, 0 20px 60px rgba(0, 0, 0, 0.3))",
  maxWidth: 380,
  width: "calc(100% - 32px)",
  padding: 20,
} as const;

export function MapDialogs({
  pending,
  onClose,
  onDone,
  showHint,
}: {
  pending: PendingMapAction;
  /** Close the dialog (clear the pending action). */
  onClose: () => void;
  /** A store op completed (rename/delete) — refresh the library. */
  onDone: () => void;
  /** Shows a message, for when the change couldn't be stored. */
  showHint?: (text: string) => void;
}) {
  const ctx = { showHint, onLibraryChange: onDone };
  const [name, setName] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const renaming = pending?.kind === "rename";
  const deleting = pending?.kind === "delete";

  const confirmRename = async () => {
    const next = name.trim();
    if (pending?.kind === "rename" && next) {
      await change(ctx, renameMapTitle(pending.id, next));
    }
    onClose();
  };
  const confirmDelete = async () => {
    if (pending?.kind === "delete") {
      await change(ctx, softDeleteMap(pending.id)); // to the Trash (recoverable), not destroyed
    }
    onClose();
  };

  const confirmMove = async (folderId: string | null) => {
    if (pending?.kind === "move") {
      await change(ctx, moveMapToFolder(pending.id, folderId));
    }
    onClose();
  };

  // Mount only the active dialog (not both always-on) so there's a single Cancel/confirm pair in the
  // tree at a time. Each is `open` from mount, so the wrapper's effect runs showModal() immediately.
  return (
    <>
      {renaming ? (
        <Dialog
          open
          onClose={onClose}
          ariaLabel={t("start.renameMap")}
          onOpen={() => {
            setName(pending?.kind === "rename" ? pending.title : "");
            inputRef.current?.focus();
            requestAnimationFrame(() => inputRef.current?.select()); // once the name is in
          }}
          style={SURFACE}
        >
          <h3 style={{ ...typeScale.title, margin: "0 0 12px" }}>{t("start.renameMap")}</h3>
          <input
            ref={inputRef}
            className="st-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") confirmRename();
            }}
            placeholder={t("start.mapName")}
            aria-label={t("start.newMapName")}
          />
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 16 }}>
            <button type="button" className="st-btn" onClick={onClose}>
              {t("common.cancel")}
            </button>
            <button
              type="button"
              className="st-btn st-btn-primary"
              disabled={!name.trim()}
              onClick={confirmRename}
            >
              {t("common.rename")}
            </button>
          </div>
        </Dialog>
      ) : null}

      {deleting ? (
        <DeleteDialog
          heading={t("start.moveMapToTrash")}
          body={t("start.moveMapToTrashConfirm", {
            name: pending?.kind === "delete" ? pending.title || t("common.untitled") : "",
          })}
          action={t("start.moveToTrash")}
          onClose={onClose}
          onConfirm={confirmDelete}
        />
      ) : null}

      {pending?.kind === "move" ? (
        <MoveDialog
          title={pending.title}
          onClose={onClose}
          onMove={confirmMove}
          onNew={async (name) => {
            let folder: string | undefined;
            await change(
              ctx,
              createFolder(name).then((f) => {
                folder = f?.id;
              }),
            );
            if (folder) await confirmMove(folder);
            else onClose();
          }}
        />
      ) : null}
    </>
  );
}

/** Asks before something is deleted. */
export function DeleteDialog({
  heading,
  body,
  action,
  onClose,
  onConfirm,
}: {
  heading: string;
  body: string;
  action: string;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open onClose={onClose} ariaLabel={heading} style={SURFACE}>
      <h3 style={{ ...typeScale.title, margin: "0 0 8px" }}>{heading}</h3>
      <p style={{ margin: "0 0 4px", color: "var(--st-ink2)", overflowWrap: "anywhere" }}>{body}</p>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 16 }}>
        <button type="button" className="st-btn" onClick={onClose}>
          {t("common.cancel")}
        </button>
        <button
          type="button"
          className="st-btn"
          style={{
            background: colors.dangerFill,
            borderColor: colors.dangerFill,
            color: "#fff",
          }}
          onClick={onConfirm}
        >
          {action}
        </button>
      </div>
    </Dialog>
  );
}

function MoveDialog({
  title,
  onClose,
  onMove,
  onNew,
}: {
  title: string;
  onClose: () => void;
  onMove: (folderId: string | null) => void;
  /** Move it into a new folder with this name. */
  onNew: (name: string) => void;
}) {
  const folders = useFolders(0); // read anew each time it opens
  const wide = {
    justifyContent: "flex-start",
    width: "100%",
    textAlign: "left",
    overflowWrap: "anywhere",
  } as const;
  const heading = t("start.moveNamedTo", { name: title || t("common.untitled") });
  return (
    <Dialog open onClose={onClose} ariaLabel={heading} style={SURFACE}>
      <h3 style={{ ...typeScale.title, margin: "0 0 12px" }}>{heading}</h3>
      <div style={{ display: "grid", gap: 6 }}>
        <button type="button" className="st-btn" style={wide} onClick={() => onMove(null)}>
          {t("start.topLevelNoFolder")}
        </button>
        {folders.map((f) => (
          <button
            key={f.id}
            type="button"
            className="st-btn"
            style={wide}
            onClick={() => onMove(f.id)}
          >
            📁 {f.name}
          </button>
        ))}
        <button
          type="button"
          className="st-btn"
          style={{ ...wide, opacity: 0.85 }}
          onClick={() => {
            let n = 1;
            while (folders.some((folder) => folder.name === `Folder ${n}`)) n++;
            onNew(`Folder ${n}`);
          }}
        >
          {t("start.newFolderMoveHere")}
        </button>
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 16 }}>
        <button type="button" className="st-btn" onClick={onClose}>
          {t("common.cancel")}
        </button>
      </div>
    </Dialog>
  );
}
