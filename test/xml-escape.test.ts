import { describe, expect, it } from "vitest";
import { escapeXmlAttr, escapeXmlContent } from "../src/io/xml";

describe("XML escapers", () => {
  it("drop characters illegal in XML 1.0, keep whitespace and escape markup", () => {
    const dirty = 'a\u0000b\u0001c\u000bd￾e\tf\ng\r<&>"';
    expect(escapeXmlContent(dirty)).toBe('abcde\tf\ng\r&lt;&amp;&gt;"');
    // In an attribute a literal line break is folded to a space by the reader, so it's a reference.
    expect(escapeXmlAttr(dirty)).toBe("abcde&#9;f&#10;g&#10;&lt;&amp;&gt;&quot;");
  });
});
