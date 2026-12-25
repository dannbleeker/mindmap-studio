import { renderNote } from "../noteFormat";

/** A note as HTML for a file: a link to a topic or a map, which only the app can follow, is plain text. */
export function exportNote(note: string): string {
  return renderNote(note).replace(
    /<a href="#[^"]*" class="mm-inote-link">([\s\S]*?)<\/a>/g,
    (_, label: string) => label,
  );
}
