import { describe, expect, it, vi } from "vitest";
import { parseImport } from "../src/io/importDispatch";
import { serializeLibrary } from "../src/io/library";
import type { MindMapDoc } from "../src/model/types";

// parseImport routes a file to the right parser by extension. Pure (file in, {doc, warnings} out), so
// the extension matrix is unit-testable. We exercise the text-based formats directly (their real
// parsers) and the injected `.mmap` fallback + warning forwarding via a stub importer.

const file = (name: string, content: string) => new File([content], name);
const nativeDoc = (title: string): MindMapDoc => ({
  schemaVersion: 1,
  id: "d",
  title,
  root: { id: "r", topic: title, children: [] },
});
// The .mmap importer is heavy + binary; inject a stub so the fallback branch is testable without it.
const stubMmap = (doc: MindMapDoc, warnings: string[] = []) =>
  vi.fn(async () => ({ parseMmap: () => ({ doc, warnings }) }) as never);

describe("parseImport — size cap", () => {
  it("refuses a file over the import cap before reading it, with a readable message", async () => {
    const huge = new File(["x"], "big.opml");
    Object.defineProperty(huge, "size", { value: 101 * 1024 * 1024 });
    await expect(parseImport(huge, stubMmap(nativeDoc("x")))).rejects.toThrow(
      /big\.opml is too large to import \(101 MB; the limit is 100 MB\)/,
    );
  });
});

describe("parseImport — extension routing", () => {
  it("routes Markdown / Markmap (.md, .markdown) to the markdown parser", async () => {
    const { doc, warnings } = await parseImport(
      file("notes.md", "# Plan\n- a\n- b"),
      stubMmap(nativeDoc("x")),
    );
    expect(doc.root.topic).toBe("Plan");
    expect(doc.root.children.map((c) => c.topic)).toEqual(["a", "b"]);
    expect(warnings).toHaveLength(1); // non-native formats carry a lossy-import note
    expect(warnings[0]).toMatch(/Markdown/i);
  });

  it("routes Mermaid (.mmd) to the mermaid parser", async () => {
    const { doc } = await parseImport(
      file("d.mmd", "mindmap\n  root((Root))\n    Child"),
      stubMmap(nativeDoc("x")),
    );
    expect(doc.root.topic).toBe("Root");
  });

  it("routes native .json / .mmst losslessly through parseDoc", async () => {
    const native = nativeDoc("Native");
    const json = JSON.stringify(native);
    expect((await parseImport(file("m.json", json), stubMmap(nativeDoc("x")))).doc.title).toBe(
      "Native",
    );
    expect((await parseImport(file("m.mmst", json), stubMmap(nativeDoc("x")))).doc.title).toBe(
      "Native",
    );
  });

  it("leaves out where another library kept the map", async () => {
    const native = { ...nativeDoc("N"), meta: { pinned: true, folderId: "f", accent: "#112233" } };
    const { doc } = await parseImport(file("m.json", JSON.stringify(native)), stubMmap(native));
    expect(doc.meta).toEqual({ accent: "#112233" });
  });

  it("routes OPML (.opml) to the opml parser (not the .mmap fallback)", async () => {
    const opml =
      '<?xml version="1.0"?><opml version="2.0"><head><title>O</title></head><body><outline text="A"></outline></body></opml>';
    const { doc } = await parseImport(file("o.opml", opml), stubMmap(nativeDoc("x")));
    expect(doc.title).toBe("O"); // parsed by fromOpml (the stub fallback would yield "x")
  });

  it("attaches a lossy-import note for non-native formats but not for native .json/.mmst", async () => {
    const opml =
      '<?xml version="1.0"?><opml version="2.0"><head><title>O</title></head><body><outline text="A"></outline></body></opml>';
    const lossy = await parseImport(file("o.opml", opml), stubMmap(nativeDoc("x")));
    expect(lossy.warnings).toHaveLength(1);
    expect(lossy.warnings[0]).toMatch(/OPML/i);
    // Native lossless schema gets no note.
    const native = await parseImport(
      file("m.json", JSON.stringify(nativeDoc("N"))),
      stubMmap(nativeDoc("x")),
    );
    expect(native.warnings).toEqual([]);
  });

  it("routes MindMup (.mup) to its parser", async () => {
    const mup = JSON.stringify({
      id: 1,
      title: "Up",
      ideas: { "1": { id: 2, title: "kid", ideas: {} } },
    });
    const { doc } = await parseImport(file("m.mup", mup), stubMmap(nativeDoc("x")));
    expect(doc.root.topic).toBe("Up");
  });

  it("falls back to the injected .mmap importer for an unrecognised/.mmap file and forwards its warnings", async () => {
    const imp = stubMmap(nativeDoc("FromMmap"), ["dropped tasks"]);
    const { doc, warnings } = await parseImport(file("legacy.mmap", "binary"), imp);
    expect(imp).toHaveBeenCalledTimes(1); // the heavy importer only loads on this branch
    expect(doc.title).toBe("FromMmap");
    expect(warnings).toEqual(["dropped tasks"]);
  });

  it("treats an unknown extension as the .mmap fallback (no silent drop)", async () => {
    const imp = stubMmap(nativeDoc("Y"));
    await parseImport(file("mystery.weird", "x"), imp);
    expect(imp).toHaveBeenCalledTimes(1);
  });
});

describe("files that aren't maps", () => {
  it("names the problem", async () => {
    const notMmap = async () => ({
      parseMmap: () => {
        throw new Error("could not unzip");
      },
    });
    await expect(parseImport(file("a.png", "x"), notMmap)).rejects.toThrow("This type of file");
    await expect(parseImport(file("a.mmap", "x"), notMmap)).rejects.toThrow("could not unzip");
    const backup = serializeLibrary([nativeDoc("x")], []);
    await expect(parseImport(file("lib.json", backup), notMmap)).rejects.toThrow("on its own");
  });
});

describe("text in other encodings", () => {
  const imported = async (name: string, bytes: Uint8Array) =>
    (await parseImport(new File([bytes as BlobPart], name), stubMmap(nativeDoc("x")))).doc;
  const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
  const utf16 = (s: string) => new Uint8Array(Uint16Array.from(s, (c) => c.charCodeAt(0)).buffer);
  const opml = (encoding: string) =>
    `<?xml version="1.0" encoding="${encoding}"?><opml version="2.0"><body><outline text="Smørrebrød"/></body></opml>`;

  it("reads them as the file says", async () => {
    expect((await imported("a.opml", latin1(opml("ISO-8859-1")))).root.topic).toBe("Smørrebrød");
    expect((await imported("a.opml", utf16(`\ufeff${opml("utf-16")}`))).root.topic).toBe(
      "Smørrebrød",
    );
    expect((await imported("a.md", utf16("\ufeff# Møde\n- a"))).root.topic).toBe("Møde");
  });

  it("reads what an older Windows program saved without saying so", async () => {
    expect((await imported("a.md", latin1("# Rødgrød\n- a"))).root.topic).toBe("Rødgrød");
  });

  it("falls back to UTF-8", async () => {
    const bytes = new TextEncoder().encode(opml("no-such-thing"));
    expect((await imported("a.opml", bytes)).root.topic).toBe("Smørrebrød");
  });
});
