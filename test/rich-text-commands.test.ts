// @vitest-environment jsdom
//
// The selection-based replacements for document.execCommand (backlog item 25). These assert the
// contract that actually matters: the markup each command leaves behind must serialise to the same
// markdown the old execCommand output did, since both editors round-trip through htmlToNote. DOM
// shape is an implementation detail; the markdown is the observable behaviour.
import { beforeEach, describe, expect, it } from "vitest";
import { htmlToNote, renderNote } from "../src/noteFormat";
import {
  applyColor,
  cellAtCaret,
  createLink,
  formatBlock,
  insertHtml,
  insertText,
  rangeWithin,
  splitItem,
  tidyChecklist,
  toCellBelow,
  toggleInline,
  toggleList,
} from "../src/richTextCommands";

let root: HTMLDivElement;

beforeEach(() => {
  document.body.innerHTML = "";
  root = document.createElement("div");
  root.contentEditable = "true";
  document.body.appendChild(root);
});

/** Select `text` inside the root's first text node (or the whole contents when omitted). */
function selectAll(el: Node = root): void {
  const sel = window.getSelection();
  const r = document.createRange();
  r.selectNodeContents(el);
  sel?.removeAllRanges();
  sel?.addRange(r);
}

function selectSubstring(needle: string): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const i = (node.textContent ?? "").indexOf(needle);
    if (i >= 0) {
      const r = document.createRange();
      r.setStart(node, i);
      r.setEnd(node, i + needle.length);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(r);
      return;
    }
    node = walker.nextNode();
  }
  throw new Error(`no text node containing ${needle}`);
}

describe("toggleInline", () => {
  it("wraps the selection in a semantic tag that serialises to markdown", () => {
    for (const [tag, md] of [
      ["b", "**word**"],
      ["i", "*word*"],
      ["s", "~~word~~"],
    ] as const) {
      root.innerHTML = "word";
      selectAll();
      toggleInline(root, tag);
      expect(htmlToNote(root.innerHTML)).toBe(md);
    }
  });

  it("toggles off when the selection is already wholly inside the tag", () => {
    root.innerHTML = "<b>word</b>";
    selectSubstring("word");
    toggleInline(root, "b");
    expect(htmlToNote(root.innerHTML)).toBe("word");
  });

  it("toggles off a select-all over fully formatted content (Ctrl+A, Ctrl+B)", () => {
    // Found in a real browser, not jsdom: selectNodeContents(root) puts commonAncestorContainer at
    // the ROOT, so an ancestor-only lookup finds no <b> and double-wraps to <b><b>word</b></b>.
    root.innerHTML = "<b>word</b>";
    selectAll();
    toggleInline(root, "b");
    expect(root.querySelectorAll("b")).toHaveLength(0);
    expect(htmlToNote(root.innerHTML)).toBe("word");
  });

  it("toggles off across several separately wrapped runs", () => {
    root.innerHTML = "<b>one</b> <b>two</b>";
    selectAll();
    toggleInline(root, "b");
    expect(root.querySelectorAll("b")).toHaveLength(0);
    expect(root.textContent).toBe("one two");
  });

  it("formats when only part of the selection is already formatted, without nesting the tag", () => {
    root.innerHTML = "<b>one</b> two";
    selectAll();
    toggleInline(root, "b");
    expect(root.textContent).toBe("one two");
    // One <b> around the lot — not <b><b>one</b> two</b>, which would pile up over repeated use.
    expect(root.querySelectorAll("b")).toHaveLength(1);
    expect(htmlToNote(root.innerHTML)).toBe("**one two**");
  });

  it("formats a selection that PARTIALLY crosses elements, where surroundContents throws", () => {
    // The boundaries must land mid-element: a range that merely *contains* whole elements is fine for
    // surroundContents, so a whole-contents selection wouldn't exercise this at all.
    root.innerHTML = "<span>one</span><span>two</span>";
    const [a, b] = Array.from(root.querySelectorAll("span"));
    const r = document.createRange();
    r.setStart(a.firstChild as Text, 1); // inside "one"
    r.setEnd(b.firstChild as Text, 2); // inside "two"
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(r);
    // Prove the precondition: this is exactly the range surroundContents refuses.
    expect(() => r.cloneRange().surroundContents(document.createElement("b"))).toThrow();
    toggleInline(root, "b");
    expect(root.querySelector("b")?.textContent).toBe("netw");
    expect(root.textContent).toBe("onetwo");
  });

  it("keeps the text selected so formats can be stacked", () => {
    root.innerHTML = "word";
    selectAll();
    toggleInline(root, "b");
    toggleInline(root, "i");
    // Both applied to the same word, in either nesting order.
    expect(htmlToNote(root.innerHTML)).toBe("***word***");
  });

  it("no-ops on a collapsed selection (the one deliberate behaviour change)", () => {
    root.innerHTML = "word";
    const r = document.createRange();
    r.setStart(root.firstChild as Node, 2);
    r.collapse(true);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(r);
    toggleInline(root, "b");
    expect(root.innerHTML).toBe("word");
  });

  it("ignores a selection outside the editor", () => {
    const outside = document.createElement("div");
    outside.textContent = "elsewhere";
    document.body.appendChild(outside);
    root.innerHTML = "word";
    selectAll(outside);
    toggleInline(root, "b");
    expect(root.innerHTML).toBe("word");
    expect(outside.innerHTML).toBe("elsewhere");
  });
});

describe("applyColor", () => {
  it("wraps the selection in a coloured span", () => {
    root.innerHTML = "word";
    selectAll();
    applyColor(root, "#ff0000");
    expect(root.querySelector("span")?.style.color).toBe("rgb(255, 0, 0)");
    expect(root.textContent).toBe("word");
  });

  it("recolours an existing span instead of nesting a second one", () => {
    root.innerHTML = "word";
    selectAll();
    applyColor(root, "#ff0000");
    selectSubstring("word");
    applyColor(root, "#0000ff");
    expect(root.querySelectorAll("span")).toHaveLength(1);
    expect(root.querySelector("span")?.style.color).toBe("rgb(0, 0, 255)");
  });
});

describe("insertText", () => {
  it("replaces the selection with plain text (the paste path)", () => {
    root.innerHTML = "hello world";
    selectSubstring("world");
    insertText(root, "there");
    expect(root.textContent).toBe("hello there");
  });

  it("inserts markup as literal text, never as live DOM", () => {
    root.innerHTML = "x";
    selectAll();
    insertText(root, "<img onerror=alert(1)>");
    expect(root.querySelector("img")).toBeNull();
    expect(root.textContent).toBe("<img onerror=alert(1)>");
  });
});

describe("createLink", () => {
  it("wraps the captured range in an anchor that serialises to a markdown link", () => {
    root.innerHTML = "click me";
    selectSubstring("click me");
    const range = rangeWithin(root) as Range;
    createLink(range, "https://example.com");
    expect(htmlToNote(root.innerHTML)).toBe("[click me](https://example.com)");
  });
});

// The last commands off execCommand. Tractable here because the markdown subset is flat (serializeList
// reads only direct <li> children, so nesting isn't representable) and because Enter/Backspace inside
// an item is native contentEditable behaviour, not something execCommand provided.
describe("toggleList", () => {
  it("turns loose text into a bulleted list", () => {
    root.innerHTML = "milk";
    selectAll();
    toggleList(root, false);
    expect(htmlToNote(root.innerHTML)).toBe("- milk");
  });

  it("turns loose text into a numbered list", () => {
    root.innerHTML = "first";
    selectAll();
    toggleList(root, true);
    expect(htmlToNote(root.innerHTML)).toBe("1. first");
  });

  it("makes one item per block across a multi-block selection", () => {
    root.innerHTML = "<div>milk</div><div>eggs</div><div>bread</div>";
    selectAll();
    toggleList(root, false);
    expect(root.querySelectorAll("li")).toHaveLength(3);
    expect(htmlToNote(root.innerHTML)).toBe("- milk\n- eggs\n- bread");
  });

  it("numbers items in document order", () => {
    root.innerHTML = "<div>one</div><div>two</div>";
    selectAll();
    toggleList(root, true);
    expect(htmlToNote(root.innerHTML)).toBe("1. one\n2. two");
  });

  it("toggles a whole list back off", () => {
    root.innerHTML = "<ul><li>milk</li><li>eggs</li></ul>";
    selectAll();
    toggleList(root, false);
    expect(root.querySelectorAll("li")).toHaveLength(0);
    expect(root.querySelector("ul")).toBeNull();
    expect(root.textContent).toBe("milkeggs");
  });

  it("switches a bulleted list to numbered without losing items", () => {
    root.innerHTML = "<ul><li>one</li><li>two</li></ul>";
    selectAll();
    toggleList(root, true);
    expect(root.querySelector("ol")).toBeTruthy();
    expect(root.querySelector("ul")).toBeNull();
    expect(htmlToNote(root.innerHTML)).toBe("1. one\n2. two");
  });

  it("switches numbered back to bulleted", () => {
    root.innerHTML = "<ol><li>one</li></ol>";
    selectAll();
    toggleList(root, false);
    expect(htmlToNote(root.innerHTML)).toBe("- one");
  });

  it("lifts a block's contents into the item rather than nesting the wrapper", () => {
    // <li><div>x</div></li> serialises with a stray blank line, and the flat markdown subset has no
    // use for the wrapper.
    root.innerHTML = "<div>milk</div>";
    selectAll();
    toggleList(root, false);
    expect(root.querySelector("li > div")).toBeNull();
    expect(htmlToNote(root.innerHTML)).toBe("- milk");
  });

  it("keeps inline formatting inside an item", () => {
    root.innerHTML = "<div>buy <b>milk</b></div>";
    selectAll();
    toggleList(root, false);
    expect(htmlToNote(root.innerHTML)).toBe("- buy **milk**");
  });

  it("ignores a selection outside the editor", () => {
    const outside = document.createElement("div");
    outside.textContent = "elsewhere";
    document.body.appendChild(outside);
    root.innerHTML = "milk";
    selectAll(outside);
    toggleList(root, false);
    expect(root.innerHTML).toBe("milk");
  });
});

describe("formatBlock", () => {
  it("wraps loose text in the requested block", () => {
    root.innerHTML = "Title";
    selectAll();
    formatBlock(root, "h1");
    expect(htmlToNote(root.innerHTML)).toBe("# Title");
  });

  it("retags an existing block", () => {
    root.innerHTML = "<p>Title</p>";
    selectSubstring("Title");
    formatBlock(root, "h2");
    expect(htmlToNote(root.innerHTML)).toBe("## Title");
  });

  it("toggles back to a paragraph when the same tag is re-applied", () => {
    root.innerHTML = "<h3>Title</h3>";
    selectSubstring("Title");
    formatBlock(root, "h3");
    expect(htmlToNote(root.innerHTML)).toBe("Title");
  });

  it("tolerates the angle-bracket form execCommand accepted", () => {
    root.innerHTML = "<p>Title</p>";
    selectSubstring("Title");
    formatBlock(root, "<h1>");
    expect(htmlToNote(root.innerHTML)).toBe("# Title");
  });
});

describe("commands on part of a longer note", () => {
  it("makes only the selected line a heading", () => {
    root.innerHTML = "<div>one</div><div>two</div>";
    const text = root.firstChild?.firstChild as Text;
    const r = document.createRange();
    r.setStart(text, 0);
    r.setEnd(text, 3);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(r);
    formatBlock(root, "h1");
    expect(root.innerHTML).toBe("<h1>one</h1><div>two</div>");
  });

  it("leaves loose lines after a break, and a list, out of the heading", () => {
    root.innerHTML = "one<br>two<ul><li>item</li></ul>";
    selectSubstring("one");
    formatBlock(root, "h1");
    expect(root.querySelector("h1")?.textContent).toBe("one");
    expect(root.querySelectorAll("ul > li")).toHaveLength(1);
  });

  it("doesn't nest an existing table inside a new list", () => {
    root.innerHTML = "<div>a</div><table><tbody><tr><td>x</td></tr></tbody></table>";
    selectAll();
    toggleList(root, false);
    expect(root.querySelector("li table")).toBeNull();
    expect(root.querySelector("ul > li")?.textContent).toBe("a");
  });
});

describe("blocks around structures and empty notes", () => {
  /** Put the caret (nothing selected) at child index `i` of the root. */
  const caretAt = (i: number) => {
    const r = document.createRange();
    r.setStart(root, i);
    r.collapse(true);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(r);
  };

  it("keeps the order when the selection spans a list", () => {
    root.innerHTML = "<p>one</p>\n<ul><li>item</li></ul>\n<p>two</p>";
    selectAll();
    formatBlock(root, "h2");
    expect(htmlToNote(root.innerHTML)).toBe("## one\n\n- item\n\n## two");
    root.innerHTML = "<p>one</p>\n<table><tbody><tr><td>x</td></tr></tbody></table>\n<p>two</p>";
    selectAll();
    toggleList(root, true);
    expect(Array.from(root.children, (c) => c.tagName)).toEqual(["OL", "TABLE", "OL"]);
  });

  it("makes no empty items or headings from the line breaks between blocks", () => {
    root.innerHTML = "<p>one</p>\n<p>two</p>";
    selectAll();
    toggleList(root, false);
    expect(htmlToNote(root.innerHTML)).toBe("- one\n- two");
  });

  it("puts several lines in one code block, on their own lines, and back", () => {
    root.innerHTML = "<p>one</p>\n<p>two</p>";
    selectAll();
    formatBlock(root, "pre");
    expect(htmlToNote(root.innerHTML)).toBe("```\none\ntwo\n```");
    root.innerHTML = "<pre><code>one\ntwo</code></pre>";
    selectAll(root.querySelector("code") as Node);
    formatBlock(root, "pre");
    expect(htmlToNote(root.innerHTML)).toBe("one\ntwo");
  });

  it("starts a block in an empty note, which stays empty until typed in", () => {
    root.innerHTML = "";
    caretAt(0);
    formatBlock(root, "h1");
    const h1 = root.querySelector("h1") as HTMLElement;
    expect(h1).toBeTruthy();
    expect(h1.contains(window.getSelection()?.anchorNode ?? null)).toBe(true);
    expect(htmlToNote(root.innerHTML)).toBe("");
  });

  it("starts a block at a caret between blocks", () => {
    root.innerHTML = "<p>one</p><p>two</p>";
    caretAt(1);
    formatBlock(root, "pre");
    expect(Array.from(root.children, (c) => c.tagName)).toEqual(["P", "PRE", "P"]);
  });
});

describe("selections across lines", () => {
  const render = (md: string) => {
    root.innerHTML = renderNote(md);
    selectAll();
  };
  const note = () => htmlToNote(root.innerHTML);

  it("formats each list item and paragraph on its own", () => {
    render("one\n\n- three\n- four");
    toggleInline(root, "b");
    expect(note()).toBe("**one**\n\n- **three**\n- **four**");
    toggleInline(root, "b");
    expect(note()).toBe("one\n\n- three\n- four");
  });

  it("formats only the covered part of the first and last line", () => {
    root.innerHTML = "<p>one two</p><p>three four</p>";
    const [a, b] = Array.from(root.querySelectorAll("p"));
    const r = document.createRange();
    r.setStart(a.firstChild as Text, 4);
    r.setEnd(b.firstChild as Text, 5);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(r);
    toggleInline(root, "i");
    expect(note()).toBe("one *two*\n\n*three* four");
  });

  it("formats each side of a line break", () => {
    root.innerHTML = "one<br>two";
    selectAll();
    toggleInline(root, "s");
    expect(note()).toBe("~~one~~\n~~two~~");
  });

  it("links each line", () => {
    render("- a\n- b");
    createLink(rangeWithin(root) as Range, "https://x.test/");
    expect(note()).toBe("- [a](https://x.test/)\n- [b](https://x.test/)");
  });

  it("turns lists off where they stand, and mixed kinds into one first", () => {
    render("a\n\n---\n\nb");
    toggleList(root, false);
    const listed = note();
    selectAll();
    toggleList(root, false);
    expect(note().split(/\n+/)).toEqual(listed.split(/\n+/).map((l) => l.replace(/^- /, "")));

    render("- a\n\n1. b");
    toggleList(root, false);
    expect(note()).toBe("- a\n\n- b");
    toggleList(root, false);
    expect(note()).toBe("a\n\nb");
    expect(root.querySelector("ul,ol")).toBeNull();
  });

  it("turns one item off without moving it", () => {
    render("- a\n- b\n- c");
    selectSubstring("b");
    toggleList(root, false);
    expect(note()).toBe("- a\n\nb\n\n- c");
  });

  it("lists a code block line by line", () => {
    render("```\na\nb\n```");
    toggleList(root, false);
    expect(note()).toBe("- a\n- b");
  });
});

describe("rendered notes", () => {
  const show = (md: string) => {
    root.innerHTML = renderNote(md);
  };
  const md = () => htmlToNote(root.innerHTML);

  it.each([
    ["b", "**a**"],
    ["i", "*a*"],
    ["s", "~~a~~"],
  ] as const)("switches %s off again after the note was rendered", (tag, text) => {
    show(text);
    selectAll();
    toggleInline(root, tag);
    expect(md()).toBe("a");
  });

  it("treats a picture on a server as one thing", () => {
    const pic = "![cat](https://x.test/c.png)";
    show(`see ${pic} here`);
    selectAll();
    toggleInline(root, "b");
    expect(md()).toBe(`**see ${pic} here**`);

    show(`[${pic}](https://y.test/)`);
    selectAll();
    toggleInline(root, "b");
    expect(md().split(pic)).toHaveLength(2);
  });

  it("covers the whole selection when its end sits in the parent of the text", () => {
    root.innerHTML = "hello";
    const text = root.firstChild as Text;
    const sel = window.getSelection();
    const r = document.createRange();
    r.setStart(text, 2);
    r.setEnd(root, 1);
    sel?.removeAllRanges();
    sel?.addRange(r);
    toggleInline(root, "b");
    expect(md()).toBe("he**llo**");
  });

  it("doesn't nest links", () => {
    show("a [b](https://old.test/) c");
    selectAll();
    createLink(rangeWithin(root) as Range, "https://new.test/");
    expect(md()).toBe("[a b c](https://new.test/)");
    selectSubstring("b");
    createLink(rangeWithin(root) as Range, "https://third.test/");
    expect(root.querySelectorAll("a a")).toHaveLength(0);
    expect(md()).toBe("[a b c](https://third.test/)");
  });
});

describe("formatting lines of which some are done", () => {
  it("leaves the formatted ones as they are and keeps them all selected", () => {
    root.innerHTML = renderNote("**one**\n\ntwo\n\n**three**");
    selectAll();
    toggleInline(root, "b");
    expect(htmlToNote(root.innerHTML)).toBe("**one**\n\n**two**\n\n**three**");
    expect(window.getSelection()?.toString().replace(/\s/g, "")).toBe("onetwothree");
    toggleInline(root, "b");
    expect(htmlToNote(root.innerHTML)).toBe("one\n\ntwo\n\nthree");
  });
});

describe("a triple-clicked line", () => {
  it.each([
    [() => formatBlock(root, "h2"), "## one\n\ntwo"],
    [() => formatBlock(root, "pre"), "```\none\n```\n\ntwo"],
    [() => toggleList(root, false), "- one\n\ntwo"],
  ])("is the only one changed", (run, note) => {
    root.innerHTML = "one<div>two</div>";
    const r = document.createRange();
    r.setStart(root.firstChild as Node, 0);
    r.setEnd(root.querySelector("div") as Node, 0); // how Chromium ends it
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(r);
    run();
    expect(htmlToNote(root.innerHTML)).toBe(note);
  });
});

it("insertHtml puts markup at the caret", () => {
  root.innerHTML = "ad";
  const r = document.createRange();
  r.setStart(root.firstChild as Node, 1);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(r);
  insertHtml(root, "<b>b</b>c");
  expect(root.innerHTML).toBe("a<b>b</b>cd");
});

describe("with just a caret in a line", () => {
  const caretAt = (node: Node, offset: number) => window.getSelection()?.collapse(node, offset);
  /** What typing does: it replaces what is selected. */
  const type = (text: string) => {
    window.getSelection()?.getRangeAt(0).deleteContents();
    insertText(root, text);
  };

  it.each([
    ["a list", () => toggleList(root, false), "- alpha more"],
    ["a numbered list", () => toggleList(root, true), "1. alpha more"],
    ["a heading", () => formatBlock(root, "h1"), "# alpha more"],
    ["code", () => formatBlock(root, "pre"), "```\nalpha more\n```"],
  ])("keeps it for the next key when making %s, and back", (_, press, markdown) => {
    root.innerHTML = "<div>before</div><div>alpha</div>";
    caretAt(root.children[1].firstChild as Node, 5);
    press();
    type(" more");
    expect(htmlToNote(root.innerHTML)).toContain(markdown);
    press();
    type("!");
    expect(htmlToNote(root.innerHTML)).toMatch(/^before\n+alpha more!$/);
  });

  it("starts a list in an empty note and on an empty line", () => {
    root.innerHTML = "";
    caretAt(root, 0);
    toggleList(root, false);
    type("one");
    expect(htmlToNote(root.innerHTML)).toBe("- one");

    root.innerHTML = "<div>text</div><div><br></div>";
    caretAt(root.children[1], 0);
    toggleList(root, false);
    type("two");
    expect(htmlToNote(root.innerHTML)).toMatch(/^text\n+- two$/);
  });

  it("turns off an empty bullet", () => {
    root.innerHTML = "<ul><li>one</li><li><br></li></ul>";
    caretAt(root.querySelectorAll("li")[1], 0);
    toggleList(root, false);
    type("after");
    expect(htmlToNote(root.innerHTML)).toMatch(/^- one\n+after$/);
  });
});

describe("commands on text of several lines", () => {
  const md = () => htmlToNote(root.innerHTML);

  it("makes each pasted line an item or heading of its own", () => {
    for (const [html, at] of [
      ["", root],
      ["<p><br></p>", null],
    ] as const) {
      root.innerHTML = html;
      window.getSelection()?.collapse(at ?? (root.firstChild as Node), 0);
      insertText(root, "one\r\ntwo\nthree");
      expect(md()).toBe("one\ntwo\nthree");
      selectAll();
      toggleList(root, false);
      expect(md()).toBe("- one\n- two\n- three");
    }
  });

  it("takes only the line the caret is in", () => {
    root.innerHTML = renderNote("one\ntwo\nthree");
    selectSubstring("two");
    window.getSelection()?.collapseToEnd();
    formatBlock(root, "h1");
    expect(md()).toBe("one\n\n# two\n\nthree");
    insertText(root, "!");
    expect(md()).toBe("one\n\n# two!\n\nthree");
  });

  it("makes a heading of each line of a code block", () => {
    root.innerHTML = renderNote("```\none\n\ntwo\n```");
    selectAll();
    formatBlock(root, "h2");
    expect(md()).toBe("## one\n\n## two");
  });

  it("lists the line just pasted", () => {
    window.getSelection()?.collapse(root, 0);
    insertText(root, "hello");
    toggleList(root, false);
    expect(md()).toBe("- hello");
  });

  it("keeps the numbers of a list that an item is taken out of", () => {
    root.innerHTML = renderNote("24. a\n25. b\n26. c");
    selectSubstring("b");
    toggleList(root, true);
    expect(md()).toBe("24. a\n\nb\n\n26. c");
  });
});

describe("pasting over a selection of several lines", () => {
  const paste = (note: string, from: [string, number], to: [string, number], text: string) => {
    root.innerHTML = renderNote(note);
    const find = (needle: string) => {
      const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (texts.nextNode())
        if (texts.currentNode.textContent === needle) return texts.currentNode;
      throw new Error(needle);
    };
    window.getSelection()?.setBaseAndExtent(find(from[0]), from[1], find(to[0]), to[1]);
    insertText(root, text);
    return htmlToNote(root.innerHTML);
  };

  it("replaces a whole list", () => {
    root.innerHTML = renderNote("- milk\n- eggs");
    selectAll();
    insertText(root, "new");
    expect(htmlToNote(root.innerHTML)).toBe("new");
    expect(paste("- milk\n- eggs", ["milk", 0], ["eggs", 4], "new")).toBe("new");
    expect(paste("# T\n\npara\n\n- a", ["T", 0], ["a", 1], "new")).toBe("new");
  });

  it("joins the first and last line around it", () => {
    expect(paste("- aaa\n- bbb\n- ccc", ["aaa", 1], ["bbb", 1], "Z")).toBe("- aZbb\n- ccc");
    expect(paste("- aaa\n- bbb\n- ccc", ["aaa", 1], ["ccc", 1], "Z")).toBe("- aZcc");
    expect(paste("- [ ] aaa\n- [ ] bbb", [" aaa", 4], [" bbb", 1], "Z")).toBe("- [ ] aaaZbbb");
    expect(paste("hello world\n\nfoo bar", ["hello world", 6], ["foo bar", 4], "Z")).toBe(
      "hello Zbar",
    );
    expect(paste("para\n\n- one\n\nend", ["para", 2], ["one", 2], "Z")).toBe("paZe\n\nend");
  });

  it("leaves the line after whole ones alone", () => {
    expect(paste("one\n\ntwo\n\nthree", ["one", 0], ["three", 0], "Z")).toBe("Z\n\nthree");
  });

  it("leaves no empty bullets before a table", () => {
    const note = "- x1\n- x2\n- x3\n\n| A | B |\n| --- | --- |\n| c | d |";
    expect(paste(note, ["x1", 0], ["A", 1], "Z")).toBe("- Z\n\n|  | B |\n| --- | --- |\n| c | d |");
  });

  it("keeps the cells of a table", () => {
    const table = "| A | B |\n| --- | --- |\n| c | d |";
    expect(paste(table, ["A", 1], ["d", 0], "Z")).toBe("| AZ |  |\n| --- | --- |\n|  | d |");
  });
});

it("recolours a word that had a colour of its own", () => {
  root.innerHTML = 'one <span style="color: red;">two</span>';
  selectAll();
  applyColor(root, "blue");
  expect(root.querySelectorAll("span")).toHaveLength(1);
  expect(root.querySelector("span")?.textContent).toBe("one two");
});

describe("typing in a checklist", () => {
  const typed = (html: string) => {
    const el = document.createElement("div");
    el.innerHTML = html;
    el.addEventListener("input", tidyChecklist);
    el.dispatchEvent(new Event("input"));
    return el.innerHTML;
  };
  const box = '<input type="checkbox">';

  it("keeps one box, in front", () => {
    expect(typed(`<ul><li>${box} Milk${box}<span> Eggs</span></li></ul>`)).toBe(
      `<ul><li>${box} Milk<span> Eggs</span></li></ul>`,
    );
    expect(typed(`<ul><li>un${box} paid</li></ul>`)).toBe(`<ul><li>${box} unpaid</li></ul>`);
    const fine = `<ul><li>${box} Milk<ul><li>${box} Oat</li></ul></li><li>Plain</li></ul>`;
    expect(typed(fine)).toBe(fine);
  });
});

describe("Enter in a checklist", () => {
  const caret = (text: string, offset: number) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode())
      if (walker.currentNode.textContent === text)
        window.getSelection()?.collapse(walker.currentNode, offset);
  };

  it("starts another item to tick off, with what followed the caret", () => {
    root.innerHTML = renderNote("- [x] one two\n- [ ] three");
    caret(" one two", 4);
    splitItem(root);
    insertText(root, "Z");
    expect(htmlToNote(root.innerHTML)).toBe("- [x] one\n- [ ] Z two\n- [ ] three");
  });

  it("leaves the list from an empty item", () => {
    root.innerHTML = renderNote("- [ ] one\n- [ ] two");
    caret(" one", 4);
    splitItem(root);
    splitItem(root);
    insertText(root, "Z");
    expect(htmlToNote(root.innerHTML)).toBe("- [ ] one\n\nZ\n\n- [ ] two");
  });

  it("goes to the cell below in a table, and stays in the last row", () => {
    root.innerHTML = renderNote("| A | B |\n| --- | --- |\n| one | two |");
    const cell = () => cellAtCaret(root) as HTMLTableCellElement;
    caret("B", 1);
    toCellBelow(cell());
    expect(cell().textContent).toBe("two");
    toCellBelow(cell());
    expect(cell().textContent).toBe("two");
  });

  it("splits a plain item too", () => {
    root.innerHTML = renderNote("1. onetwo\n2. three");
    caret("onetwo", 3);
    splitItem(root);
    expect(htmlToNote(root.innerHTML)).toBe("1. one\n2. two\n3. three");
  });

  it("pastes lines as items of the same kind", () => {
    root.innerHTML = renderNote("- [x] one\n- [ ] two");
    caret(" one", 4);
    insertText(root, "\nx\ny");
    insertText(root, "Z");
    expect(root.querySelectorAll("li")).toHaveLength(4);
    expect(htmlToNote(root.innerHTML)).toBe("- [x] one\n- [ ] x\n- [ ] yZ\n- [ ] two");
  });

  it("goes when the list is numbered instead", () => {
    root.innerHTML = renderNote("- [x] one\n- [ ] two");
    selectAll();
    toggleList(root, true);
    expect(root.querySelector("input")).toBeNull();
    expect(htmlToNote(root.innerHTML)).toBe("1. one\n2. two");
  });
});

it("makes no items of the empty lines pasted into a list", () => {
  root.innerHTML = "<ol><li>one</li><li><br></li></ol>";
  window.getSelection()?.collapse(root.querySelectorAll("li")[1], 0);
  insertText(root, "x\n\ny\n");
  insertText(root, "Z");
  expect([...root.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["one", "x", "yZ"]);
});

describe("toggleInline over a part of a formatted run", () => {
  const off = (html: string, word: string, tag: "b" | "i" = "b") => {
    root.innerHTML = html;
    selectSubstring(word);
    toggleInline(root, tag);
    return root.innerHTML;
  };

  it("takes the format off that part only", () => {
    expect(off("<b>one two three</b>", "two")).toBe("<b>one </b>two<b> three</b>");
    const note = renderNote(htmlToNote(root.innerHTML));
    expect(note).toContain("<strong>one</strong> two <strong>three</strong>");
    expect(off("<b>one two</b>", "one")).toBe("one<b> two</b>");
    expect(off("<b>one <i>two three</i> four</b>", "two")).toBe(
      "<b>one </b><i>two</i><b><i> three</i> four</b>",
    );
    expect(off("<b>one <i>two three</i></b>", "three", "i")).toBe("<b>one <i>two </i>three</b>");
    expect(off("<b><strong>one two</strong></b>", "two")).toBe("<b><strong>one </strong></b>two");
  });

  it("keeps the text selected, for the next format", () => {
    off("<b>one two three</b>", "two");
    expect(window.getSelection()?.toString()).toBe("two");
    toggleInline(root, "i");
    expect(root.innerHTML).toBe("<b>one </b><i>two</i><b> three</b>");
    toggleInline(root, "i");
    toggleInline(root, "b");
    expect(htmlToNote(root.innerHTML)).toContain("two");
    expect(root.textContent).toBe("one two three");
  });
});

describe("the selection after a format over text that had it in part", () => {
  it("is still all of it", () => {
    root.innerHTML = "one <b>two</b> three";
    const range = document.createRange();
    range.setStart(root.firstChild as Text, 0);
    range.setEnd(root.querySelector("b")?.firstChild as Text, 3);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    toggleInline(root, "b");
    expect(window.getSelection()?.toString()).toBe("one two");
    toggleInline(root, "b");
    expect(root.innerHTML).toBe("one two three");
  });
});

describe("a format on inline code", () => {
  it("goes around all of the code, and comes off again", () => {
    root.innerHTML = "Run <code>npm install</code> first";
    selectSubstring("install");
    toggleInline(root, "b");
    expect(root.innerHTML).toBe("Run <b><code>npm install</code></b> first");
    const note = htmlToNote(root.innerHTML);
    expect(note).toBe("Run **`npm install`** first");
    expect(renderNote(note)).toContain("<strong><code>npm install</code></strong>");
    toggleInline(root, "b");
    expect(root.innerHTML).toBe("Run <code>npm install</code> first");
  });

  it("that is inside the code already isn't written into it", () => {
    expect(htmlToNote("Run <code>npm <b>install</b></code>")).toBe("Run `npm install`");
  });
});
