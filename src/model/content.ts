import type { MindMapDoc } from "./types";

/** A map's content in a comparable form: whatever the key order, and without where and when the library
 *  keeps it. */
export function contentOf(doc: MindMapDoc): string {
  const { updatedAt, folderId, pinned, trashedAt, ...meta } = doc.meta ?? {};
  return JSON.stringify({ ...doc, meta }, (_key, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
      : value,
  );
}
