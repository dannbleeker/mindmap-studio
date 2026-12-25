import { describe, expect, it } from "vitest";
import { parsePaste, parseTable, tableToForest, urlToTitle } from "../src/io/pasteTable";

// parseTable detects a spreadsheet block (interior tab / consistent commas) without hijacking an
// indented outline; tableToForest maps rows → topics (+ note / tags); parsePaste routes between the
// table and outline parsers.
describe("parseTable", () => {
  it("splits a TSV block into rows × cells", () => {
    expect(parseTable("Task\tOwner\nA\tAnn\nB\tBo")).toEqual([
      ["Task", "Owner"],
      ["A", "Ann"],
      ["B", "Bo"],
    ]);
  });

  it("ignores an indented outline (leading tabs are not column separators)", () => {
    expect(parseTable("Theme\n\tIdea\n\tIdea")).toBeNull();
  });

  it("falls back to commas only when every line has them, and needs ≥2 columns", () => {
    expect(parseTable("a,b\nc,d")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
    expect(parseTable("just one\nplain line")).toBeNull(); // no delimiter
    expect(parseTable("single\ncolumn")).toBeNull(); // 1 column
  });
});

describe("parseTable on what isn't, or isn't simply, a table", () => {
  it("doesn't take prose or bullets with commas for CSV", () => {
    expect(parseTable("Hello, world")).toBeNull();
    expect(parseTable("1,000 users\nand, by the way, more")).toBeNull(); // uneven columns
    expect(parseTable("- red, green\n- blue, black")).toBeNull();
    expect(parseTable("  red, green\n  blue, black")).toBeNull();
  });

  it("keeps a quoted multi-line cell in its row", () => {
    expect(parseTable('Name\tNote\nA\t"line1\r\nline ""2"" x"\nB\tx')).toEqual([
      ["Name", "Note"],
      ["A", 'line1\nline "2" x'],
      ["B", "x"],
    ]);
  });

  it("reads a quote that never closes as text", () => {
    expect(parseTable('"A\t1\nB\t2')).toEqual([
      ['"A', "1"],
      ["B", "2"],
    ]);
  });
});

describe("tableToForest", () => {
  it("uses headers to label note lines and split a Tags column", () => {
    const rows = [
      ["Topic", "Owner", "Tags"],
      ["Launch", "Ann", "q3, urgent"],
      ["Research", "Bo", "q4"],
    ];
    const forest = tableToForest(rows);
    expect(forest.map((n) => n.topic)).toEqual(["Launch", "Research"]);
    expect(forest[0].note).toBe("Owner: Ann");
    expect(forest[0].tags).toEqual(["q3", "urgent"]);
    expect(forest[1].tags).toEqual(["q4"]);
  });

  it("without headers, row[0] is the topic and the rest become plain note lines", () => {
    const forest = tableToForest([
      ["A", "first note", "second"],
      ["B", "x"],
    ]);
    expect(forest[0]).toMatchObject({ topic: "A", note: "first note\nsecond" });
    expect(forest[0].tags).toBeUndefined();
    expect(forest[1]).toMatchObject({ topic: "B", note: "x" });
  });

  it("skips blank rows and never produces an empty topic", () => {
    const forest = tableToForest([
      ["", ""],
      ["", "note only"],
    ]);
    expect(forest).toHaveLength(1);
    expect(forest[0].topic).toBe("(untitled)");
  });
});

describe("parsePaste", () => {
  it("makes a topic of a single row, also when it looks like a header", () => {
    expect(parsePaste("Name\tEmail\tPhone").map((n) => n.topic)).toEqual(["Name"]);
  });

  it("routes a table block to the row-per-topic parser", () => {
    const forest = parsePaste("Topic\tOwner\nLaunch\tAnn");
    expect(forest).toHaveLength(1);
    expect(forest[0]).toMatchObject({ topic: "Launch", note: "Owner: Ann" });
  });

  it("routes an indented outline to the outline parser (nesting preserved)", () => {
    const forest = parsePaste("Theme\n\tIdea");
    expect(forest).toHaveLength(1);
    expect(forest[0].topic).toBe("Theme");
    expect(forest[0].children.map((c) => c.topic)).toEqual(["Idea"]);
  });

  it("turns a lone URL into one titled, linked node (offline, no fetch)", () => {
    const forest = parsePaste("https://www.example.com/blog/my-great-post");
    expect(forest).toHaveLength(1);
    expect(forest[0]).toMatchObject({
      topic: "My Great Post", // last path segment, de-slugged + Title Cased
      hyperlink: "https://www.example.com/blog/my-great-post",
    });
    expect(forest[0].children).toEqual([]);
  });

  it("falls back to the host when the URL has no path slug, and strips a file extension", () => {
    expect(parsePaste("https://www.example.com/").at(0)?.topic).toBe("example.com");
    expect(parsePaste("https://example.com/docs/report.pdf").at(0)?.topic).toBe("Report");
  });

  it("does not hijack text that merely contains a URL, or a non-http(s) scheme", () => {
    // A URL with trailing prose is an outline line, not a single-link paste.
    expect(parsePaste("see https://example.com for more")[0].hyperlink).toBeUndefined();
    // A dangerous scheme is never linkified.
    const bad = parsePaste("javascript:alert(1)");
    expect(bad[0].hyperlink).toBeUndefined();
  });
});

describe("urlToTitle", () => {
  it("capitalises words, not the letters after a Danish one", () => {
    expect(urlToTitle("https://x.dk/sm%C3%B8rrebr%C3%B8d-p%C3%A5-%C3%A6g")).toBe(
      "Smørrebrød På Æg",
    );
  });
});

describe("rows whose first column ends in a number", () => {
  it("stay a table", () => {
    for (const rows of [
      "SKU-1,250\nSKU-2,300",
      "Lamp #1,200\nLamp #2,300",
      "item_1,200\nitem_2,300",
      "2026-01-15,250 kr\n2026-01-16,300 kr",
      "15/12,250 kr\n16/12,300 kr",
      "12:30,250 kr\n13:45,300 kr",
    ])
      expect(parseTable(rows)?.map((r) => r.length)).toEqual([2, 2]);
    expect(parseTable("Desk 1,200-1,500 kr\nLamp 1,100-1,300 kr")).toBeNull();
    expect(parseTable("**1,200** users\n**1,500** users")).toBeNull();
  });
});

describe("quoted CSV cells", () => {
  it("keeps the delimiter and doubled quotes inside a quoted cell", () => {
    expect(parseTable('"Smith, John",Sales\n"say ""hi""",x')).toEqual([
      ["Smith, John", "Sales"],
      ['say "hi"', "x"],
    ]);
  });

  it("treats an unclosed quote as plain text", () => {
    expect(parseTable('"a,b\nc,d')).toEqual([
      ['"a', "b"],
      ["c", "d"],
    ]);
  });
});

describe("lists as Word puts them on the clipboard", () => {
  it.each([
    "•\tFirst\r\n•\tSecond",
    "1.\tFirst\n2.\tSecond",
    "o\tFirst\n§\tSecond",
    "· First\n▪ Second",
  ])("reads %j as topics, not as a table", (text) => {
    expect(parsePaste(text).map((n) => [n.topic, n.children.length])).toEqual([
      ["First", 0],
      ["Second", 0],
    ]);
  });
  it.each(["a.\tScope\nb)\tCost", "1.1.\tScope\n1.2.\tCost", "ii.\tScope\niii.\tCost"])(
    "reads the markers of %j",
    (text) => {
      expect(parsePaste(text).map((n) => n.topic)).toEqual(["Scope", "Cost"]);
    },
  );
  it("still reads a table whose rows are numbered", () => {
    expect(parseTable("1.\tAnn\tNorth\n2.\tBo\tSouth")?.[1]).toEqual(["2.", "Bo", "South"]);
  });
});

describe("amounts with a decimal comma", () => {
  it.each([
    "Mælk 12,50\nBrød 24,95",
    "Milk 12,50 kr\nBread 24,95 kr.",
    "Husleje 12.500,00\nMad -3.200,50",
    "Milk €12,50\nBread €8,00",
    "12,50 kr.\n13,00 kr.",
    "3,5 %\n-4,1 %",
    "1.234,50\n99,00",
    "Mælk 12,-\nBrød 25,-",
    "12,-\n25,- kr",
    "Milk 12,50 (2 stk)\nBread 8,25 (1 stk)",
    "Rent $1,200.50\nFood $3,400.10",
    "MacBook ($1,999)\niPhone ($1,099)",
    "Rent US$1,200 - US$1,500\nFood $1,100 - $1,300",
    "1,200 m2\n1,500 m2",
    "Rent ~1,200\nFood ~1,100",
    "Rent:1,200\nFood:1,500",
    "Goal ≥1,200 users\nMax ≤2,500 users",
    "2×1,200 kg\n-1,500 kg",
    "Rent $1,200,000\nFood $3,400,000",
    "$1,200.50 rent\n$3,400.10 food",
    "Fliser 125,50 kr/m2\nMælk 8,75 kr pr. 500 g.",
  ])("are topics: %j", (text) => {
    expect(parseTable(text)).toBeNull();
    expect(parsePaste(text).map((n) => n.topic)).toEqual(text.split("\n"));
    expect(parseTable(`${text.replace("\n", "\n\n")}\n`)).toBeNull();
  });
  it.each(["Ann,30\nBo,40", "2024,100\n2025,200", "1,5\n2,5"])("but %j is a table", (text) => {
    expect(parseTable(text)?.[0]).toHaveLength(2);
  });
});

it("reads a paste with very many line separators at once", () => {
  const start = performance.now();
  expect(parsePaste(`${"\u2028".repeat(100_000)}a\tb\nc\td`)).toHaveLength(2);
  expect(performance.now() - start).toBeLessThan(1500); // took 9 s
});

it("reads one column, or one cell, with a line break in a cell", () => {
  const topics = (text: string) => parsePaste(text).map((n) => n.topic);
  expect(topics('Rent\r\n"Travel\nand hotel"\r\nFood\r\n')).toEqual([
    "Rent",
    "Travel and hotel",
    "Food",
  ]);
  expect(topics('"line one\nline two"\r\n')).toEqual(["line one line two"]);
  expect(topics('"Hello" she said\nGoodbye')).toEqual(['"Hello" she said', "Goodbye"]);
});

it("keeps an outline that has a quotation over two lines in it", () => {
  const text =
    '# Notes\n\n- Quote of the week:\n"Do or do not.\nThere is no try."\n- Next steps\n  - Call Bob\n';
  expect(parseTable(text)).toBeNull();
  const [notes] = parsePaste(text);
  expect(notes.topic).toBe("Notes");
  expect(notes.children.at(-1)?.children[0].topic).toBe("Call Bob");
  expect(parsePaste('"- a\n- b"\nFood').map((n) => n.topic)).toEqual(["- a - b", "Food"]);
});
