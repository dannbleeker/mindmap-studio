// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { htmlToNote, linkUrl, noteCounts, pairedBrackets, renderNote } from "../src/noteFormat";

describe("noteCounts", () => {
  it("counts words + chars, treating whitespace-only as zero words", () => {
    expect(noteCounts("")).toEqual({ words: 0, chars: 0 });
    expect(noteCounts("   \n ")).toEqual({ words: 0, chars: 5 });
    expect(noteCounts("hello world")).toEqual({ words: 2, chars: 11 });
    expect(noteCounts("  two   spaced  words ")).toEqual({ words: 3, chars: 22 });
  });
});

describe("renderNote", () => {
  it("reads the language of a code block, and a line made to look like one, quickly", () => {
    expect(renderNote("``` js  title\nx\n```")).toContain('class="language-js"');
    const start = performance.now();
    renderNote(`${"`".repeat(3)}${"a".repeat(200_000)}\``);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it("renders headings, bold, italic, and code", () => {
    expect(renderNote("# Title")).toBe("<h1>Title</h1>");
    expect(renderNote("**bold** and *italic* and `code`")).toBe(
      "<p><strong>bold</strong> and <em>italic</em> and <code>code</code></p>",
    );
  });

  it("leaves signs with a space on both sides alone", () => {
    const text = "if x == 1 and y == 2, 2 ** 3 ** 4, a ~~ b ~~ c";
    expect(renderNote(text)).toBe(`<p>${text}</p>`);
    for (const code of ["if a==b and c == d", "2**3 is 8 and 2 ** 4 is 16"])
      expect(renderNote(code)).toBe(`<p>${code}</p>`);
    expect(renderNote("==a b== and **c == d**")).toBe(
      "<p><mark>a b</mark> and <strong>c == d</strong></p>",
    );
  });

  it("keeps formatting that ends in a space", () => {
    expect(renderNote("==Due: == Friday, x == 1")).toBe("<p><mark>Due: </mark> Friday, x == 1</p>");
    expect(htmlToNote("<p><b>Due: </b> Friday, a<i> b</i></p>")).toBe("**Due:**  Friday, a *b*");
    expect(htmlToNote("<p><s> </s>x</p>").trim()).toBe("x");
  });

  it("renders strikethrough", () => {
    expect(renderNote("~~gone~~")).toBe("<p><del>gone</del></p>");
  });

  it("renders bullet lists", () => {
    expect(renderNote("- one\n- two")).toBe("<ul>\n<li>one</li>\n<li>two</li>\n</ul>");
  });

  it("renders numbered lists as an <ol> (auto-numbered)", () => {
    expect(renderNote("1. one\n2. two")).toBe("<ol>\n<li>one</li>\n<li>two</li>\n</ol>");
  });

  it("keeps bullet and numbered lists as separate blocks", () => {
    expect(renderNote("- a\n1. b")).toBe("<ul>\n<li>a</li>\n</ul>\n<ol>\n<li>b</li>\n</ol>");
  });

  it("renders only http(s) links", () => {
    expect(renderNote("[site](https://x.test)")).toContain(
      '<a href="https://x.test" target="_blank" rel="noopener noreferrer">site</a>',
    );
  });

  it("renders in-app note links (#node= / #map=) as marked, non-navigating anchors", () => {
    expect(renderNote("[topic](#node=n3)")).toContain(
      '<a href="#node=n3" class="mm-inote-link">topic</a>',
    );
    // A cross-map link's & is escaped to &amp; in the href; the DOM decodes it back on read.
    expect(renderNote("[plan](#map=m7&node=n3)")).toContain(
      '<a href="#map=m7&amp;node=n3" class="mm-inote-link">plan</a>',
    );
    // A javascript: target is NOT matched (only #node= / #map=), so it stays inert text.
    expect(renderNote("[x](#javascript=alert(1))")).not.toContain("<a ");
  });

  it("renders embedded images only, and links ones on a server (#11)", () => {
    const remote = renderNote("![cat](https://x.test/c.png)");
    expect(remote).not.toContain("<img");
    expect(remote).toContain('<a href="https://x.test/c.png"');
    expect(remote).toContain("🖼 cat");
    expect(renderNote("![](data:image/png;base64,AAAA)")).toContain(
      '<img src="data:image/png;base64,AAAA" alt="" />',
    );
    // a non-image / dangerous scheme is left as text, never an <img>
    expect(renderNote("![x](javascript:alert(1))")).not.toContain("<img");
    expect(renderNote("![x](ftp://h/f.png)")).not.toContain("<img");
  });

  it("renders a pipe table as a <table> with a header row (#11)", () => {
    // Segments are newline-joined like the rest of renderNote's output; the browser ignores the
    // whitespace, so assert on the structural pieces rather than one concatenated string.
    const flat = renderNote("| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |").replace(/\n/g, "");
    expect(flat).toContain("<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody>");
    expect(flat).toContain("<tr><td>1</td><td>2</td></tr>");
    expect(flat).toContain("<tr><td>3</td><td>4</td></tr>");
    expect(flat).toContain("</tbody></table>");
  });

  it("treats a pipe row with no separator as a normal paragraph (#11)", () => {
    expect(renderNote("| not | a table |")).toBe("<p>| not | a table |</p>");
  });

  it("renders ==highlight== as <mark> (#10)", () => {
    expect(renderNote("a ==big== deal")).toBe("<p>a <mark>big</mark> deal</p>");
  });

  it("renders a ```fenced``` code block verbatim, no inline transforms (#10)", () => {
    const html = renderNote("```\nconst x = **not bold**;\n<b>raw</b>\n```");
    expect(html).toBe("<pre><code>const x = **not bold**;\n&lt;b&gt;raw&lt;/b&gt;</code></pre>");
  });

  it("renders - [ ] / - [x] as checklist items with checkboxes (#10)", () => {
    const html = renderNote("- [ ] todo\n- [x] done");
    expect(html).toContain('<li><input type="checkbox" disabled> todo</li>');
    expect(html).toContain('<li><input type="checkbox" disabled checked> done</li>');
  });

  it("escapes HTML so notes can't inject markup", () => {
    expect(renderNote("<script>alert(1)</script>")).toBe(
      "<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>",
    );
    // a javascript: link is not turned into an anchor
    expect(renderNote("[x](javascript:alert(1))")).not.toContain("<a ");
  });

  it("escapes quotes so a link URL can't break out of the href attribute", () => {
    // Regression: `"` used to pass through escapeHtml, so a markdown link URL
    // containing a quote broke out of href="…" and injected a live attribute
    // (e.g. an event handler) — a stored XSS, since notes render via
    // dangerouslySetInnerHTML and can arrive from an imported map.
    const styled = renderNote('[c](https://a"style=color:red)');
    expect(styled).not.toContain('"style=');
    expect(styled).toContain("&quot;style=color:red");
    expect(renderNote('[h](https://x"onmouseover=alert)')).not.toMatch(/"onmouseover/i);
  });
});

describe("htmlToNote", () => {
  const roundTrip = (md: string) => htmlToNote(renderNote(md));

  it("keeps formatting around a single one of its own marks", () => {
    for (const [html, md] of [
      ["<mark>a = b</mark>", "==a = b=="],
      ["<del>about ~5 days</del>", "~~about ~5 days~~"],
      ["<strong>2 * 3 bold</strong>", "**2 * 3 bold**"],
      ["<em>2 * 3 it</em>", "*2 * 3 it*"],
    ]) {
      expect(htmlToNote(html)).toBe(md);
      expect(renderNote(md)).toContain(html);
    }
  });

  it("links an address with a capital scheme", () => {
    expect(renderNote("[a](Https://x.dk)")).toContain('href="Https://x.dk"');
    expect(renderNote("[a](JavaScript:alert)")).not.toContain("<a");
  });

  it("round-trips the markdown subset (md → html → md)", () => {
    for (const md of [
      "plain text",
      "**bold**",
      "*italic*",
      "~~gone~~",
      "`code`",
      "# Title",
      "## Sub",
      "- one\n- two",
      "1. one\n2. two",
      "[site](https://x.test)",
      "para one\n\npara two",
      "![cat](https://x.test/c.png)",
    ]) {
      expect(roundTrip(md)).toBe(md);
    }
  });

  it("round-trips a pipe table (md → html → md) (#11)", () => {
    const md = "| A | B |\n| --- | --- |\n| 1 | 2 |";
    expect(roundTrip(md)).toBe(md);
  });

  it("serialises a pasted/typed <table> back to pipe markdown (#11)", () => {
    const html =
      "<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>";
    expect(htmlToNote(html)).toBe("| A | B |\n| --- | --- |\n| 1 | 2 |");
  });

  it("serialises an <img> back to markdown (#11)", () => {
    expect(htmlToNote('<img src="https://x.test/c.png" alt="cat" />')).toBe(
      "![cat](https://x.test/c.png)",
    );
  });

  it("round-trips highlight + checklist (md → html → md) (#10)", () => {
    expect(roundTrip("a ==big== deal")).toBe("a ==big== deal");
    expect(roundTrip("- [ ] todo\n- [x] done")).toBe("- [ ] todo\n- [x] done");
  });

  it("serialises <mark> and a <pre> code block back to markdown (#10)", () => {
    expect(htmlToNote("<p>a <mark>hot</mark> take</p>")).toBe("a ==hot== take");
    expect(htmlToNote("<pre>const x = 1;</pre>")).toBe("```\nconst x = 1;\n```");
  });

  it("serialises a checklist <li> with an <input> checkbox back to task markdown (#10)", () => {
    const html =
      '<ul><li><input type="checkbox"> open</li><li><input type="checkbox" checked> shut</li></ul>';
    expect(htmlToNote(html)).toBe("- [ ] open\n- [x] shut");
  });

  it("normalises the tag soup execCommand emits (b/i/s/strike/div)", () => {
    expect(htmlToNote("<b>x</b>")).toBe("**x**");
    expect(htmlToNote("<i>x</i>")).toBe("*x*");
    expect(htmlToNote("<s>x</s>")).toBe("~~x~~");
    expect(htmlToNote("<strike>x</strike>")).toBe("~~x~~");
    expect(htmlToNote("<div>line one</div><div>line two</div>")).toBe("line one\n\nline two");
  });

  it("serialises an empty / whitespace editor to an empty string", () => {
    expect(htmlToNote("")).toBe("");
    expect(htmlToNote("<br>")).toBe("");
    expect(htmlToNote("<div><br></div>")).toBe("");
  });
});

describe("renderNote attribute safety", () => {
  const attributesOf = (md: string) => {
    const div = document.createElement("div");
    div.innerHTML = renderNote(md);
    return [...div.querySelectorAll("*")].flatMap((el) => [...el.attributes].map((a) => a.name));
  };

  it("never lets nested link syntax break out of a generated attribute", () => {
    const payloads = [
      "![[t](https://a.invalid)](https://x/onerror=document.title=1//)",
      "[x](https://a/[b)](#node=/onmouseover=document.title=1//)",
      "[x](https://a/![b](https://c/onerror=1//))",
      "[![a](https://i/[z)](https://b/onerror=1//)](https://c)",
      '[`c`](https://a/`"onload=1`)',
    ];
    for (const md of payloads)
      for (const name of attributesOf(md))
        expect([
          "href",
          "src",
          "alt",
          "class",
          "target",
          "rel",
          "data-img",
          "data-alt",
          "contenteditable",
        ]).toContain(name);
  });

  it("ignores placeholder characters smuggled in by the note itself", () => {
    expect(renderNote("\uE0000\uE001 `a`")).toBe("<p>0 <code>a</code></p>");
  });

  it("leaves emphasis markers inside code spans and URLs alone", () => {
    expect(renderNote("`**x**`")).toBe("<p><code>**x**</code></p>");
    expect(renderNote("[x](https://a/*b*/c?d==e==f)")).toContain('href="https://a/*b*/c?d==e==f"');
  });

  it("still formats link labels, wraps links in emphasis and links a picture", () => {
    expect(renderNote("**[a *b*](https://x)**")).toBe(
      '<p><strong><a href="https://x" target="_blank" rel="noopener noreferrer">a <em>b</em></a></strong></p>',
    );
    expect(renderNote("[![p](data:image/png;base64,AA==)](https://x)")).toBe(
      '<p><a href="https://x" target="_blank" rel="noopener noreferrer"><img src="data:image/png;base64,AA==" alt="p" /></a></p>',
    );
  });

  it("round-trips a literal pipe in a table cell", () => {
    const md = "| a | b |\n| --- | --- |\n| x \\| y | z |";
    expect(renderNote(md)).toContain("<td>x | y</td><td>z</td>".replace("><td", ">\n<td"));
    expect(htmlToNote(renderNote(md))).toBe(md);
  });
});

describe("renderNote link and image targets", () => {
  it("links a mail address", () => {
    expect(renderNote("[me](mailto:a@x.test)")).toContain('<a href="mailto:a@x.test"');
  });

  it("links remote images instead of loading them", () => {
    const html = renderNote("![pic](https://x.test/p.png) ![in](data:image/png;base64,AA==)");
    expect(html).not.toContain('<img src="https:');
    expect(html).toContain('<a href="https://x.test/p.png"');
    expect(html).toContain('<img src="data:image/png;base64,AA=="');
    const linked = renderNote("[![pic](https://x.test/p.png)](https://x.test/)");
    expect(linked.match(/<a /g)).toHaveLength(1);
    expect(linked).not.toContain("<img");
  });
});

describe("notes survive an edit", () => {
  const roundTrip = (md: string) => htmlToNote(renderNote(md));

  it.each([
    ["italics inside bold", "**a *b* c**"],
    ["a code block's language", "```js\nlet a;\n```"],
    ["a fence inside a code block", "````\n```\nx\n```\n````"],
    ["parentheses in a URL", "[map](https://x.test/wiki/Mind_(map))"],
    ["brackets in a link label", "[see [1]](https://x.test/)"],
    ["a picture on a server", "![cat](https://x.test/c.png)"],
    ["a linked picture on a server", "[![cat](https://x.test/c.png)](https://x.test/)"],
  ])("%s", (_name, md) => {
    expect(roundTrip(md)).toBe(md);
  });

  it("doesn't take inline code with three backticks for an open fence", () => {
    const html = renderNote("```npm i``` first\n\n- then");
    expect(html).not.toContain("<pre>");
    expect(html).toContain("<li>then</li>");
  });

  it("only closes a code block on a bare fence", () => {
    expect(renderNote("```\na\n```js\nb\n```\nafter")).toBe(
      "<pre><code>a\n```js\nb</code></pre>\n<p>after</p>",
    );
  });

  it("closes and reopens formatting at a line break", () => {
    expect(htmlToNote("<b>one<br>two</b>")).toBe("**one**\n**two**");
    expect(htmlToNote('<a href="https://x.test">one<br>two</a>')).toBe(
      "[one](https://x.test)\n[two](https://x.test)",
    );
  });

  it("writes a link whose URL or label has a lone bracket so that it reads back", () => {
    expect(linkUrl("https://x.test/a)b")).toBe("https://x.test/a%29b");
    expect(linkUrl("https://x.test/a_(b)")).toBe("https://x.test/a_(b)");
    expect(pairedBrackets("a]b")).toBe("a)b");
    const div = document.createElement("div");
    div.innerHTML = '<a href="https://x.test/a)b">a[b</a>';
    expect(renderNote(htmlToNote(div.innerHTML))).toContain('href="https://x.test/a%29b"');
  });

  it("stays fast on a note built to make the link pattern backtrack", () => {
    const start = Date.now();
    renderNote(`[${"![a](https://x.test/b)".repeat(400)}`);
    renderNote(`[a](https://x.test/${"(".repeat(4000)}`);
    renderNote(`**${"*a".repeat(4000)}`);
    expect(Date.now() - start).toBeLessThan(1500);
  });
});

describe("code blocks and long lines", () => {
  it("keeps blank lines and trailing spaces inside a code block", () => {
    const md = "a\n\n```js\nx  \n\n\n\ny\n```\n\nb";
    expect(htmlToNote(renderNote(md))).toBe(md);
  });

  it("renders a long run of opening brackets without hanging", () => {
    const start = performance.now();
    for (const unit of [
      "[",
      "![",
      "[a](https://x/(",
      "![](data:image/",
      "**a",
      "[![a](data:image/x)",
    ])
      renderNote(unit.repeat(20_000));
    expect(performance.now() - start).toBeLessThan(5_000);
  });

  it("still shows a large inlined picture, linked or not", () => {
    const src = `data:image/png;base64,${"A".repeat(200_000)}`;
    expect(renderNote(`![p](${src})`)).toContain(`<img src="${src}"`);
    expect(renderNote(`[![p](${src})](https://x.test/)`)).toMatch(
      /<a href="https:\/\/x\.test\/"[^>]*><img/,
    );
  });
});

it("keeps the first line typed into an empty note apart from the next", () => {
  expect(htmlToNote("one<div>two</div><div>three</div>")).toBe("one\n\ntwo\n\nthree");
  expect(htmlToNote("one<h2>two</h2>")).toBe("one\n\n## two");
  expect(htmlToNote("one<ul><li>two</li></ul>")).toBe("one\n\n- two");
  expect(htmlToNote("one<pre>two</pre>")).toBe("one\n\n```\ntwo\n```");
});

describe("notes made to be slow to read", () => {
  const quickly = (work: () => void) => {
    const start = performance.now();
    work();
    expect(performance.now() - start).toBeLessThan(2000);
  };
  const gap = " ".repeat(100_000);

  it("renders long runs of spaces quickly, whatever line break follows them", () => {
    quickly(() => {
      for (const mark of ["#", "-", "1.", "- [x]"]) renderNote(`${mark}${gap}\u2028x`);
    });
  });

  it("reads them back quickly, and tables nested in tables", () => {
    quickly(() => {
      htmlToNote(`a${gap}b<table><tr><td>a${gap}b</td></tr></table>`);
      htmlToNote(`${"<table><tr><td>".repeat(40)}x`);
    });
  });

  it("drops spaces before a line break, and line breaks inside a table cell", () => {
    expect(htmlToNote("a \t<br> b  c")).toBe("a\n b  c");
    expect(htmlToNote("<table><tr><td>a <br> <br>b  c</td></tr></table>")).toContain("| a b  c |");
  });

  it("starts a new line at a lone carriage return", () => {
    expect(renderNote("- a\r- b")).toBe(renderNote("- a\n- b"));
  });
});

describe("numbers in a note", () => {
  it("keeps the ones typed, such as dates", () => {
    for (const md of [
      "24. december",
      "24. december\n31. december\n1. januar",
      "1. one\n2. two\n3. three",
      "5. a\n6. b\n\n9. c",
      "0. zero\n1. one",
      "- x\n24. december\n- y",
      "007. Bond",
      "20241224123. id",
    ])
      expect(htmlToNote(renderNote(md)).replace(/\n\n/g, "\n")).toBe(md.replace(/\n\n/g, "\n"));
    expect(htmlToNote(renderNote("24. a\n31. b"))).toBe("24. a\n31. b");
  });

  it("counts up a list written with ones", () => {
    expect(htmlToNote(renderNote("1. a\n1. b\n1. c"))).toBe("1. a\n2. b\n3. c");
  });
});

it("leaves out list items without contents", () => {
  const box = '<input type="checkbox" disabled>';
  expect(htmlToNote("<ul><li>a</li><li><br></li><li>b</li></ul>")).toBe("- a\n- b");
  expect(htmlToNote("<ol><li>a</li><li></li><li>b</li></ol>")).toBe("1. a\n2. b");
  expect(htmlToNote(`<ul><li>${box} a</li><li>${box}&nbsp;</li></ul>`)).toBe("- [ ] a");
});

it("saves the lines of a list item as items", () => {
  expect(htmlToNote("<ol><li>a<br>b</li><li>c</li></ol>")).toBe("1. a\n2. b\n3. c");
  expect(htmlToNote("<ul><li>a<ul><li>b</li></ul></li></ul>")).toBe("- a\n- b");
});
