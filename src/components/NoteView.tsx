import type { CSSProperties } from "react";
import { renderNote } from "../noteFormat";

/** A note to read, formatted as the Notes panel shows it. A link to a topic or map goes to `onOpenLink`;
 *  the browser opens the others. */
export function NoteView({
  note,
  onOpenLink,
  style,
}: {
  note: string;
  onOpenLink: (href: string) => void;
  style?: CSSProperties;
}) {
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Enter on a link is a click
    <div
      className="mm-note-editor"
      style={style}
      onClick={(e) => {
        const href = (e.target as Element).closest("a")?.getAttribute("href");
        if (!href?.startsWith("#")) return;
        e.preventDefault();
        onOpenLink(href);
      }}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: renderNote escapes HTML first.
      dangerouslySetInnerHTML={{ __html: renderNote(note) }}
    />
  );
}
