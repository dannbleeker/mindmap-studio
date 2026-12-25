// @vitest-environment jsdom
import { fireEvent, render } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Panel } from "../src/design/primitives";

function Tags() {
  const [tags, setTags] = useState(["a", "b"]);
  const [url, setUrl] = useState("");
  return (
    <Panel>
      {tags.map((tag) => (
        <button key={tag} type="button" onClick={() => setTags(tags.filter((x) => x !== tag))}>
          {tag}
        </button>
      ))}
      <input
        key={url}
        aria-label="Link"
        defaultValue={url}
        onKeyDown={(e) => e.key === "Enter" && setUrl(e.currentTarget.value)}
      />
    </Panel>
  );
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const enter = (el: HTMLElement) => {
  el.focus();
  fireEvent.keyDown(el, { key: "Enter" });
  if (el.tagName === "BUTTON") fireEvent.click(el);
  vi.runAllTimers();
};

it("moves the focus to what came in place of the control it was in", () => {
  const { getByText, getByLabelText } = render(<Tags />);
  enter(getByText("a"));
  expect(document.activeElement).toBe(getByText("b"));
  enter(getByText("b"));
  const field = getByLabelText("Link") as HTMLInputElement;
  expect(document.activeElement).toBe(field);
  field.value = "x";
  enter(field);
  expect(field.isConnected).toBe(false);
  expect(document.activeElement).toBe(getByLabelText("Link"));
});
