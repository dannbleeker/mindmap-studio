import { describe, expect, it } from "vitest";
import { picturesToCaptions } from "../src/io/noteText";
import { xhtmlToText } from "../src/io/parseXml";

describe("picturesToCaptions", () => {
  it.each([
    ["see ![plan](data:image/png;base64,AAAA) ok", "see plan ok"],
    ["![a](data:x)![b](data:y)", "ab"],
    ["![](data:x)", ""],
    ["![web](https://x.test/a.png) [link](data:x)", "![web](https://x.test/a.png) [link](data:x)"],
    ["![open](data:x", "![open](data:x"],
    ["![gap](data:x y)", "![gap](data:x y)"],
    ["![a\nb](data:x)", "![a\nb](data:x)"],
  ])("%s", (note, text) => expect(picturesToCaptions(note)).toBe(text));
});

it("reads crafted notes in reasonable time", () => {
  const start = performance.now();
  picturesToCaptions("![".repeat(120_000));
  picturesToCaptions("![](data:".repeat(30_000));
  picturesToCaptions(`${"![](data:".repeat(30_000)})`);
  xhtmlToText(`<p>${"<script a='".repeat(20_000)}</p>`);
  expect(performance.now() - start).toBeLessThan(3000);
});

it("xhtmlToText keeps table cells apart", () => {
  const row = (a: string, b: string) => `<tr>\n<th>${a}</th><td>${b}</td>\n</tr>`;
  expect(xhtmlToText(`<table>${row("Ann", "12")}${row("Bo", "7")}</table>`)).toBe("Ann 12\nBo 7");
});

it("xhtmlToText leaves out what isn't text", () => {
  const page =
    "<html><head><title>T</title><style>a < b {}</style></head><body><p>one</p><script>x<y</script><p>two</p></body></html>";
  expect(xhtmlToText(page)).toBe("one\ntwo");
});

it("xhtmlToText keeps its place after a letter that grows in lower case", () => {
  const note = `<body><p>${"\u0130".repeat(10)} Hello</p><style>p{color:red}</style><p>after</p></body>`;
  expect(xhtmlToText(note)).toBe(`${"\u0130".repeat(10)} Hello\nafter`);
});
