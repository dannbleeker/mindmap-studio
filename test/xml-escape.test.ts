import { describe, expect, it } from "vitest";
import { escapeXmlAttr, escapeXmlContent } from "../src/io/xml";

describe("XML escapers", () => {
  it("drop characters illegal in XML 1.0 but keep tab / newline / CR and escape markup", () => {
    const dirty = 'a\u0000b\u0001c\u000bd￾e\tf\ng\r<&>"';
    expect(escapeXmlContent(dirty)).toBe('abcde\tf\ng\r&lt;&amp;&gt;"');
    expect(escapeXmlAttr(dirty)).toBe("abcde\tf\ng\r&lt;&amp;&gt;&quot;");
  });
});
