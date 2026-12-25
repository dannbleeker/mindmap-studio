// @vitest-environment jsdom
import { expect, it } from "vitest";
import { buildInteractiveHtml } from "../src/io/interactiveHtml";

it("finds and marks words on either side of a line break", () => {
  const html = buildInteractiveHtml({
    schemaVersion: 1,
    id: "d",
    title: "T",
    root: {
      id: "r",
      topic: "Root",
      children: [
        { id: "a", topic: "Alpha\nbeta (1+1)", children: [] },
        { id: "b", topic: "Other", children: [] },
      ],
    },
  });
  document.documentElement.innerHTML = html;
  const script = [...document.querySelectorAll("script:not([type])")].at(-1);
  new Function(script?.textContent ?? "")();
  const box = document.querySelector<HTMLInputElement>("#q");
  if (!box) throw new Error("no search box");
  const search = (text: string) => {
    box.value = text;
    box.dispatchEvent(new Event("input"));
    return [...document.querySelectorAll("mark")].map((m) => m.textContent);
  };
  expect(search("alpha beta")).toEqual(["Alpha\nbeta"]);
  expect(search("(1+1)")).toEqual(["(1+1)"]);
  expect(search("o")).toEqual(["o", "o", "O"]);
  expect(search("")).toEqual([]);
});
