// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { sanitizeSvg } from "../src/io/svgSanitize";

const XHTML = 'xmlns="http://www.w3.org/1999/xhtml"';

describe("sanitizeSvg", () => {
  it("removes SMIL <set>/<animate> that could rewrite an href to javascript: after the scrub", () => {
    const hostile = `<svg xmlns="http://www.w3.org/2000/svg"><a href="#"><set attributeName="href" to="javascript:alert(1)"/><animate attributeName="href" values="javascript:alert(2)"/><text>x</text></a></svg>`;
    const out = sanitizeSvg(hostile);
    expect(out).not.toMatch(/javascript:/i);
    expect(out).not.toMatch(/<(set|animate)\b/i);
    expect(out).toContain("<text>x</text>");
  });

  it("neutralises a foreignObject-based payload (the DOMPurify-killer case)", () => {
    const hostile = `<svg xmlns="http://www.w3.org/2000/svg"><g><foreignObject><div ${XHTML}>topic<img src="x" onerror="alert(1)"/><a href="javascript:alert(2)">x</a><script>alert(3)</script></div></foreignObject></g></svg>`;
    const out = sanitizeSvg(hostile);
    expect(out).not.toMatch(/onerror/i);
    expect(out).not.toMatch(/javascript:/i);
    expect(out).not.toMatch(/<script/i);
  });

  it("preserves the topic text, the xhtml div, and safe links/images", () => {
    const safe = `<svg xmlns="http://www.w3.org/2000/svg"><g><foreignObject><div ${XHTML}>Hello world<a href="https://example.com">link</a><img src="data:image/png;base64,AAAA"/></div></foreignObject></g></svg>`;
    const out = sanitizeSvg(safe);
    expect(out).toContain("Hello world");
    expect(out).toMatch(/foreignObject/i);
    expect(out).toContain("https://example.com");
    expect(out).toContain("data:image/png;base64,AAAA");
  });

  it("drops a dangerous href but keeps the element and its content", () => {
    const out = sanitizeSvg(
      `<svg xmlns="http://www.w3.org/2000/svg"><a href="vbscript:msgbox(1)"><text>label</text></a></svg>`,
    );
    expect(out).not.toMatch(/vbscript:/i);
    expect(out).toMatch(/<text/i);
    expect(out).toContain("label");
  });

  it("strips inline event handlers but keeps benign attributes", () => {
    const out = sanitizeSvg(
      `<svg xmlns="http://www.w3.org/2000/svg"><rect onclick="alert(1)" onload="alert(2)" width="10" height="10"/></svg>`,
    );
    expect(out).not.toMatch(/onclick/i);
    expect(out).not.toMatch(/onload/i);
    expect(out).toMatch(/width="10"/);
  });

  it("removes <script> even when the SVG embeds it directly", () => {
    const out = sanitizeSvg(
      `<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><circle r="5"/></svg>`,
    );
    expect(out).not.toMatch(/<script/i);
    expect(out).toMatch(/<circle/i);
  });

  it("strips hostile tags whatever their case — the folding must stay locale-INVARIANT", () => {
    // SVG is parsed as `image/svg+xml`, i.e. XML, which is CASE-SENSITIVE — so `<IFRAME>` keeps its
    // case and the `.toLowerCase()` in the sanitiser is load-bearing, not decorative.
    //
    // This test exists because `NEXT_STEPS` once carried an item to make ~103 `toLowerCase()` calls
    // "locale-safe". Executing that here would open a hole: `FORBIDDEN_TAGS` holds "iframe", "script"
    // and "link", every one of which contains an "i", and Turkish folds a dotted capital I to a
    // DOTLESS ı — so `"IFRAME".toLocaleLowerCase("tr")` is "ıframe", which is not in the set, and the
    // iframe would survive into an exported file. Case folding for a MACHINE token must never be
    // locale-sensitive. Proven by mutation: switching these calls to `toLocaleLowerCase("tr")` makes
    // this test fail while every other test in this file still passes.
    const out = sanitizeSvg(
      `<svg xmlns="http://www.w3.org/2000/svg"><IFRAME src="evil.html"/><SCRIPT>alert(1)</SCRIPT><circle r="5"/></svg>`,
    );
    expect(out).not.toMatch(/iframe/i);
    expect(out).not.toMatch(/<script/i);
    expect(out).toMatch(/<circle/i);
  });

  it("fails safe on malformed input (regex fallback, never the raw string)", () => {
    // Unclosed tags → XML parse error → conservative string strip.
    const out = sanitizeSvg(`<svg><script>alert(1)</script><rect onmouseover="x()"`);
    expect(out).not.toMatch(/<script/i);
    expect(out).not.toMatch(/onmouseover/i);
  });

  it("in the regex fallback, drops a dangerous href but keeps a safe one", () => {
    // Unclosed <rect forces the fallback; the href scrub must run both ways.
    const out = sanitizeSvg(
      `<svg><a href="javascript:alert(1)">x</a><a href="https://example.com">y</a><rect`,
    );
    expect(out).not.toMatch(/javascript:/i);
    expect(out).toContain("https://example.com");
  });
});

describe("values that would call a server", () => {
  const svg = (attrs: string) => `<svg xmlns="http://www.w3.org/2000/svg"><rect ${attrs}/></svg>`;

  it("drops a paint, filter or style that loads something, keeping references into the file", () => {
    const out = sanitizeSvg(
      svg(
        'fill="url(http://evil.test/#a)" stroke="URL ( //evil.test/b)" filter="u\\72l(http://evil.test/c)" clip-path="url(#ok)" x="1"',
      ),
    );
    expect(out).not.toContain("evil.test");
    expect(out).toContain('clip-path="url(#ok)"');
    expect(out).toContain('x="1"');
  });

  it("drops one even with a harmless reference before it", () => {
    expect(sanitizeSvg(svg('fill="url(#a) url(http://evil.test)"'))).not.toContain("evil.test");
  });

  it("drops it from markup that doesn't parse too", () => {
    const out = sanitizeSvg('<svg><rect fill="url(http://evil.test/#a)" x="1"><oops</svg>');
    expect(out).not.toContain("evil.test");
    expect(out).toContain('x="1"');
  });
});

it("gives ids a prefix, so several drawings can share a page", () => {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg"><defs><clipPath id="c"/></defs><rect clip-path="url(#c)"/><text>id="c" url(#c)</text></svg>';
  const out = sanitizeSvg(svg, "s1-");
  expect(out).toContain('<clipPath id="s1-c"');
  expect(out).toContain('clip-path="url(#s1-c)"');
  expect(out).toContain('id="c" url(#c)</text>');
});
