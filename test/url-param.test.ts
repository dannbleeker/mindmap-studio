// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useTheme } from "../src/useTheme";

afterEach(() => history.replaceState(null, "", "/"));

describe("a theme from a shared link", () => {
  it("is dropped from the address once another is picked, and nothing else is", () => {
    history.replaceState(null, "", "/?map=m&theme=dark");
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme.id).toBe("dark");
    act(() => result.current.setThemeId("light"));
    expect(location.search).toBe("?map=m");
  });
});
