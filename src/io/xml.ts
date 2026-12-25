// Shared XML escapers, named for their context so a call site can't quietly pick the wrong one.
// Element CONTENT only needs &, <, > escaped; an ATTRIBUTE value additionally needs " escaped
// (values are double-quoted everywhere we emit them). Both are used by the .opml / .smmx / .mm
// (FreeMind) writers and the OOXML (.docx / .pptx / .xlsx) builders.

/** C0 controls (except tab / LF / CR) and U+FFFE / U+FFFF are illegal in XML 1.0 even as character
 *  references: one pasted into a topic makes a .docx / .pptx / .xlsx "corrupt" and strict parsers
 *  reject the rest. Dropped by both escapers. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching the illegal controls is the point.
const XML_ILLEGAL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

/** `s` without the characters no XML file can hold. */
export function dropIllegalXml(s: string): string {
  return s.replace(XML_ILLEGAL, "");
}

/** Escape a string for XML element CONTENT (& < >). */
export function escapeXmlContent(s: string): string {
  return dropIllegalXml(s).replace(/[&<>]/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : "&gt;",
  );
}

/** Escape a string for a double-quoted XML ATTRIBUTE value (& < > "). Line breaks and tabs are written
 *  as character references: a conforming parser folds a literal one inside an attribute to a space, so
 *  a multi-line topic or note would reach the other app as a single line. Safe for content too, so the
 *  writers that emit both attributes and content use this one throughout. */
export function escapeXmlAttr(s: string): string {
  return dropIllegalXml(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/\r\n?|\n/g, "&#10;")
    .replace(/\t/g, "&#9;");
}
