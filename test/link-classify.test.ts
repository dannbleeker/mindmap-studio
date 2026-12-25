import { describe, expect, it, vi } from "vitest";
import {
  MAP_LINK_PREFIX,
  NODE_LINK_PREFIX,
  buildMapLink,
  classifyLink,
  shortLink,
} from "../src/mindmap/contract";

describe("classifyLink", () => {
  it("knows the address of a topic that the app itself gives", () => {
    vi.stubGlobal("location", { origin: "https://x.org", pathname: "/app/" });
    expect(classifyLink("https://x.org/app/?map=m%201&node=n")).toEqual({
      ...{ kind: "map", id: "m 1", nodeId: "n" },
    });
    expect(classifyLink("https://x.org/app/?map=m&node=n#mm-canvas")).toMatchObject({
      nodeId: "n",
    });
    expect(classifyLink("https://x.org/app/?map=m")).toMatchObject({ kind: "map", id: "m" });
    expect(classifyLink("https://x.org/app/?q=m").kind).toBe("external");
    expect(classifyLink("https://y.org/app/?map=m").kind).toBe("external");
    vi.unstubAllGlobals();
  });

  it("recognises an in-map topic jump (#node=)", () => {
    expect(classifyLink(`${NODE_LINK_PREFIX}abc123`)).toEqual({ kind: "node", id: "abc123" });
  });

  it("recognises an in-app map link (#map=)", () => {
    expect(classifyLink(`${MAP_LINK_PREFIX}map-7`)).toEqual({ kind: "map", id: "map-7" });
  });

  it("treats anything else as an external URL", () => {
    expect(classifyLink("https://example.test/x")).toEqual({
      kind: "external",
      url: "https://example.test/x",
    });
    expect(classifyLink("")).toEqual({ kind: "external", url: "" });
  });

  it("handles an empty target id gracefully", () => {
    expect(classifyLink(NODE_LINK_PREFIX)).toEqual({ kind: "node", id: "" });
  });

  it("recognises a cross-map topic link (#map=…&node=…)", () => {
    expect(classifyLink(`${MAP_LINK_PREFIX}m7&node=n3`)).toEqual({
      kind: "map",
      id: "m7",
      nodeId: "n3",
    });
    // A bare map link still classifies with no target node (backward-compatible).
    expect(classifyLink(`${MAP_LINK_PREFIX}m7`)).toEqual({ kind: "map", id: "m7" });
  });
});

describe("buildMapLink", () => {
  it("builds bare and node-targeted map links, round-tripping through classifyLink", () => {
    expect(buildMapLink("m7")).toBe(`${MAP_LINK_PREFIX}m7`);
    expect(buildMapLink("m7", "n3")).toBe(`${MAP_LINK_PREFIX}m7&node=n3`);
    expect(classifyLink(buildMapLink("m7", "n3"))).toEqual({ kind: "map", id: "m7", nodeId: "n3" });
  });
});

describe("shortLink", () => {
  it("keeps the app's own address in the in-app form", () => {
    vi.stubGlobal("location", { origin: "https://x.org", pathname: "/app/" });
    expect(shortLink("https://x.org/app/?map=m&node=n", "m")).toBe("#node=n");
    expect(shortLink("https://x.org/app/?map=o&node=n", "m")).toBe("#map=o&node=n");
    expect(shortLink("https://x.org/app/?map=m", "m")).toBe("#map=m");
    expect(shortLink("https://y.org/?map=m", "m")).toBe("https://y.org/?map=m");
    expect(shortLink("#map=m&node=n", "m")).toBe("#map=m&node=n");
    vi.unstubAllGlobals();
  });
});
