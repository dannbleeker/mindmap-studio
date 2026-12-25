import { describe, expect, it } from "vitest";
import { decodeBreaks } from "../src/io/markedBreaks";

describe("decodeBreaks", () => {
  it("leaves a Windows path in one piece", () => {
    for (const path of [
      String.raw`C:\Program Files\Notepad++`,
      String.raw`"C:\Users\Nina\plan.docx"`,
      String.raw`(C:\Notes)`,
      String.raw`S:\Team Files\News\2026`,
      String.raw`\\srv\New Team\News`,
    ]) {
      expect(decodeBreaks(path, "N")).toBe(path);
      const lower = path.replace(/\\N/g, "\\n");
      expect(decodeBreaks(lower, "n")).toBe(lower);
    }
    expect(decodeBreaks(String.raw`Folder\NC:\Notes\x`, "N")).toBe("Folder\nC:\\Notes\\x");
  });

  it("finds the breaks around one and in other text", () => {
    expect(decodeBreaks(String.raw`C:\New end\NThree`, "N")).toBe("C:\\New end\nThree");
    expect(decodeBreaks(String.raw`Plan B:\N\NLater`, "N")).toBe("Plan B:\n\nLater");
    expect(decodeBreaks(String.raw`one\ntwo\n- three`, "n")).toBe("one\ntwo\n- three");
  });

  it("is quick with a long line of backslashes", () => {
    const started = performance.now();
    decodeBreaks(`C:${"\\a b".repeat(50_000)}`, "n");
    decodeBreaks("\\".repeat(100_000), "n");
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
