// Shared helpers for the hand-written OOXML exporters (.docx / .pptx / .xlsx). Each format
// is an Open Packaging Conventions ZIP of XML parts; this centralises the two cross-cutting
// rules — XML escaping and the deterministic OPC zip — so they can't drift between formats.

import { strFromU8, strToU8, zipSync } from "fflate";
import { parseXml } from "./parseXml";
// OOXML text lands inside element bodies (<w:t> / <a:t> / <t>), so content escaping (& < >) is what
// the .docx / .pptx / .xlsx builders need; re-exported under the existing name they import.
export { escapeXmlContent as escapeXml } from "./xml";

// ZIP's DOS timestamp can't predate 1980; pin every entry so the same input always produces
// byte-identical output instead of carrying wall-clock time. In local time, which is what fflate writes: as
// UTC it is still 1979 west of Greenwich, and zipping fails.
export const FIXED_MTIME = new Date(1980, 0, 1).getTime();

// Zip a set of named parts into a deterministic OPC package. Key order is preserved, so callers
// control entry order; every entry's mtime is pinned for reproducible output. String parts are XML
// (UTF-8 encoded); Uint8Array parts are pre-encoded binary media (e.g. embedded PNG slide images).
export function zipOoxml(parts: Record<string, string | Uint8Array>): Uint8Array {
  const files: Record<string, [Uint8Array, { mtime: number }]> = {};
  for (const [name, part] of Object.entries(parts)) {
    files[name] = [typeof part === "string" ? strToU8(part) : part, { mtime: FIXED_MTIME }];
  }
  return zipSync(files, { level: 6 });
}

/** The part of the package that `from` (a part's path, or "" for the package itself) names for `role`, or by the
 *  relationship `id`. Not every program uses the usual names: Word for the web calls the main part of a document
 *  `word/document2.xml`. */
export function relatedPart(
  files: Record<string, Uint8Array>,
  from: string,
  role: string,
  id?: string,
): string | null {
  const folder = from.slice(0, from.lastIndexOf("/") + 1);
  const rels = files[`${folder}_rels/${from.slice(folder.length)}.rels`];
  if (!rels) return null;
  const listed = parseXml(strFromU8(rels))?.Relationships?.Relationship ?? [];
  const found = [listed]
    .flat()
    .find((r) => String(r?.["@_Type"] ?? "").endsWith(`/${role}`) && (!id || r?.["@_Id"] === id));
  const target = String(found?.["@_Target"] ?? "");
  const path = target.startsWith("/") ? target.slice(1) : folder + target.replace(/^\.\//, "");
  return target && files[path] ? path : null;
}
