// Its own file, as it sets the time zone before what it tests is loaded (see taskDate-timezone.test.ts).
import { expect, it } from "vitest";
import type { MindMapDoc } from "../src/model/types";

process.env.TZ = "America/New_York";

it("makes the zipped formats west of Greenwich too", async () => {
  expect(new Date(0).getHours()).toBe(19); // the zone took
  const root = { id: "r", topic: "R", children: [] };
  const doc: MindMapDoc = { schemaVersion: 1, id: "d", title: "R", root };
  const { buildDocx } = await import("../src/io/docx");
  const { buildXlsx } = await import("../src/io/xlsx");
  const { buildPptx } = await import("../src/io/pptx");
  const { toMmap } = await import("../src/io/mmap");
  for (const file of [buildDocx(doc), buildXlsx(doc), buildPptx(doc), toMmap(doc)])
    expect(file.length).toBeGreaterThan(500);
});
