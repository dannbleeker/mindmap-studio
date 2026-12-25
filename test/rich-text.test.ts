// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  foldSourceBreaks,
  hasFormatting,
  pastedRich,
  richToPlain,
  sanitizeRich,
} from "../src/io/richText";
import { setTopicRich } from "../src/mindmap/flow/ops";
import type { MindMapDoc } from "../src/model/types";

describe("richText sanitiser", () => {
  it("keeps allowlisted inline formatting verbatim", () => {
    expect(sanitizeRich("<b>bold</b> <i>it</i> <u>u</u> <s>s</s>")).toBe(
      "<b>bold</b> <i>it</i> <u>u</u> <s>s</s>",
    );
  });

  it("keeps a span's safe style, drops disallowed props", () => {
    expect(sanitizeRich('<span style="font-weight: 700; color: #e23">x</span>')).toBe(
      '<span style="font-weight: 700; color: #e23">x</span>',
    );
    // position is not allowlisted; color:red is a safe keyword
    expect(sanitizeRich('<span style="color: red; position: fixed">x</span>')).toBe(
      '<span style="color: red">x</span>',
    );
  });

  it("keeps the colour of a <font>, which Chrome writes while typing", () => {
    expect(sanitizeRich('<font color="#e23b3b">x</font>')).toBe(
      '<span style="color: #e23b3b">x</span>',
    );
    expect(sanitizeRich('<font color="url(x)" face="Arial">x</font>')).toBe("x");
  });

  it("drops a dangerous style value (url/expression), leaving a bare element", () => {
    expect(sanitizeRich('<span style="color: url(javascript:alert(1))">x</span>')).toBe(
      "<span>x</span>",
    );
  });

  it("drops scripts/styles with their content (no source leaks as text)", () => {
    expect(sanitizeRich("<script>alert(1)</script>hi")).toBe("hi");
    expect(sanitizeRich("<style>body{}</style>hi")).toBe("hi");
  });

  it("unwraps disallowed elements but keeps their text + nested formatting", () => {
    expect(sanitizeRich('<div onclick="x()">deep <b>bold</b></div>')).toBe("deep <b>bold</b>");
    expect(sanitizeRich('<a href="javascript:alert(1)">link</a>')).toBe("link");
    expect(sanitizeRich('<img src=x onerror="alert(1)">hi')).toBe("hi");
  });

  it("escapes text content", () => {
    expect(sanitizeRich("Tom & Jerry")).toBe("Tom &amp; Jerry");
  });

  it("richToPlain strips tags and normalises nbsp", () => {
    expect(richToPlain("<b>Hello</b>&nbsp;world")).toBe("Hello world");
    expect(richToPlain("plain")).toBe("plain");
  });

  it("hasFormatting distinguishes formatted from plain", () => {
    expect(hasFormatting("<b>x</b>")).toBe(true);
    expect(hasFormatting("plain text")).toBe(false);
  });
});

describe("setTopicRich op", () => {
  const doc: MindMapDoc = {
    schemaVersion: 1,
    id: "d",
    title: "Root",
    root: { id: "r", topic: "Root", children: [{ id: "a", topic: "A", children: [] }] },
  };

  it("sets the plain topic + the rich HTML together", () => {
    const a = setTopicRich(doc, "a", "<b>Bold</b> A", "Bold A").doc.root.children[0];
    expect(a.topic).toBe("Bold A");
    expect(a.topicRich).toBe("<b>Bold</b> A");
  });

  it("clears topicRich when rich is undefined (reverted to plain)", () => {
    const withRich = setTopicRich(doc, "a", "<b>x</b>", "x").doc;
    const reverted = setTopicRich(withRich, "a", undefined, "x").doc;
    expect(reverted.root.children[0].topicRich).toBeUndefined();
    expect(reverted.root.children[0].topic).toBe("x");
  });

  it("renaming the root via rich-text updates the doc title", () => {
    expect(setTopicRich(doc, "r", undefined, "Renamed").doc.title).toBe("Renamed");
  });
});

describe("blocks pasted into a topic", () => {
  it("become lines instead of running together", () => {
    const clean = sanitizeRich(
      "<h2>One</h2>\n<p>two <b>three</b></p>\n<ul><li>a</li><li>b</li></ul>",
    );
    expect(clean).toBe("One<br>two <b>three</b><br>a<br>b");
    expect(richToPlain(clean)).toBe("One\ntwo three\na\nb");
  });

  it("keep an empty line, and drop the break a browser adds at the end", () => {
    expect(richToPlain(sanitizeRich("a<div><br></div><div>b</div>"))).toBe("a\n\nb");
    expect(richToPlain("a<br>")).toBe("a");
  });

  it("separate table cells", () => {
    const table = "<table><tr><td>a</td><td>b</td></tr><tr><td>c</td></tr></table>";
    expect(richToPlain(sanitizeRich(table))).toBe("a b\nc");
  });
});

describe("blocks inside inline tags", () => {
  it.each([
    ['<b style="font-weight:normal"><p><span>Hello</span></p></b>', "Hello"],
    ["<b><p>One</p><p>Two</p></b><p>Three</p>", "One\nTwo\nThree"],
    ["<span><div>a</div></span><div>b</div>", "a\nb"],
    ["<b><div>a<br></div></b><div>b</div>", "a\nb"],
    ["<div><br></div><div>a</div>", "a"],
  ])("%s", (html, text) => {
    const clean = sanitizeRich(html);
    expect(richToPlain(clean)).toBe(text);
    expect(sanitizeRich(clean)).toBe(clean);
  });
});

describe("pastedRich", () => {
  it("leaves the ink, fill and weight of where the text came from behind, not its formatting", () => {
    const from =
      "color: rgb(255, 255, 255); font-style: normal; font-weight: 600; font-variant-ligatures: normal; background-color: rgb(194, 112, 26)";
    expect(pastedRich(`<meta charset="utf-8"><span style="${from}">Alpha</span>`)).toBe("Alpha");
    expect(pastedRich(`<span style="${from}">a <b>b</b></span>`)).toBe("<span>a <b>b</b></span>");
    expect(pastedRich('<span style="font-weight:700;color:#000000">Docs</span>')).toBe(
      '<span style="font-weight: 700">Docs</span>',
    );
    expect(pastedRich('a<span class="Apple-converted-space">\u00a0</span><i>b</i>')).toBe(
      "a <i>b</i>",
    );
    expect(pastedRich('<font color="red">x</font>\ny')).toBe("x y");
  });

  it("reads what Google Docs, Windows, Chrome and Excel put around the text", () => {
    const docs = (s: string) => `<b style="font-weight:normal;" id="docs-internal-guid-1">${s}</b>`;
    expect(pastedRich(docs('<span style="font-weight:400">a </span><b>c</b>'))).toBe("a <b>c</b>");
    expect(
      pastedRich('<i style="font-style:normal">a</i><u style="text-decoration:none">b</u>'),
    ).toBe("ab");
    const page = (part: string) =>
      `<html>\r\n<body>\r\n<!--StartFragment-->${part}<!--EndFragment-->\r\n</body>\r\n</html>`;
    expect(pastedRich(page("<span>word</span>"))).toBe("word");
    expect(pastedRich(page("<span> two\r\nwords</span>"))).toBe(" two words");
    expect(pastedRich('<p>line</p><br class="Apple-interchange-newline">')).toBe("line");
    const rows =
      "\r\n <col width=64>\r\n <tr>\r\n  <td>A</td>\r\n  <td>B</td>\r\n </tr>\r\n <tr>\r\n  <td>C</td>\r\n </tr>\r\n ";
    expect(pastedRich(`<table>\r\n<!--StartFragment-->${rows}<!--EndFragment-->\r\n</table>`)).toBe(
      "A B<br>C",
    );
  });
});

describe("foldSourceBreaks", () => {
  it("leaves no space at the edge of a line or a cell", () => {
    expect(foldSourceBreaks("<p>one<br>\ntwo</p>")).toBe("<p>one<br>two</p>");
    expect(foldSourceBreaks("<p>\n  Hello\n</p>")).toBe("<p>Hello</p>");
    expect(foldSourceBreaks("<p>a <b>b</b>\nc</p>")).toBe("<p>a <b>b</b> c</p>");
    const table = "<table><tbody><tr><td>x\ny</td>\n<td>b</td></tr></tbody></table>";
    expect(foldSourceBreaks(table)).toContain("<td>x y</td><td>b</td>");
  });

  it("turns the line breaks of wrapped source into spaces", () => {
    expect(foldSourceBreaks("<p>the mail\r\n  client</p>\n<p>b</p>")).toContain("the mail client");
  });
  it("takes the copied part out of the page Windows wraps it in", () => {
    const page = (part: string) =>
      `<html>\r\n<body>\r\n<!--StartFragment-->${part}<!--EndFragment-->\r\n</body>\r\n</html>`;
    expect(foldSourceBreaks(page("<b>Hello\r\nworld</b>"))).toBe("<b>Hello world</b>");
    expect(foldSourceBreaks(page("<b>Hello</b>"))).toBe("<b>Hello</b>");
  });
  it("puts a space between inline elements on lines of their own", () => {
    expect(foldSourceBreaks("<b>a</b>\n<i>b</i>")).toBe("<b>a</b> <i>b</i>");
  });
  it("leaves nothing between blocks, and keeps the breaks that show", () => {
    expect(foldSourceBreaks("<p>a</p>\n<p>b</p>")).toBe("<p>a</p><p>b</p>");
    expect(foldSourceBreaks("<pre>a\nb</pre>")).toBe("<pre>a\nb</pre>");
    expect(foldSourceBreaks("")).toBe("");
  });
});
