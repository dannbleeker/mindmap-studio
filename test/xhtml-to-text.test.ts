import { describe, expect, it } from "vitest";
import { xhtmlToText } from "../src/io/parseXml";

describe("xhtmlToText", () => {
  it("drops stylesheets and scripts with their contents", () => {
    expect(
      xhtmlToText(
        "<div><style>p { color: red }</style><p>one</p><script>go()</script><p>two</p></div>",
      ),
    ).toBe("one\ntwo");
    expect(xhtmlToText('<div><script src="x"/><p>kept</p><script>go()</script></div>')).toBe(
      "kept",
    );
  });
});
