import { describe, expect, it } from "vitest";
import { isDangerousUrl, isExportSafeUrl, withScheme } from "../src/io/urlSafety";

describe("isDangerousUrl", () => {
  it("flags script-executing schemes, including obfuscated ones", () => {
    expect(isDangerousUrl("javascript:alert(1)")).toBe(true);
    expect(isDangerousUrl("  javascript:alert(1)")).toBe(true);
    expect(isDangerousUrl("java\tscript:alert(1)")).toBe(true);
    expect(isDangerousUrl("javascript:alert(1)")).toBe(true);
    expect(isDangerousUrl("JavaScript:alert(1)")).toBe(true);
    expect(isDangerousUrl("vbscript:msgbox(1)")).toBe(true);
    expect(isDangerousUrl("data:text/html,<script>alert(1)</script>")).toBe(true);
  });

  it("allows http/https/mailto/anchors/relative links", () => {
    expect(isDangerousUrl("https://example.com")).toBe(false);
    expect(isDangerousUrl("http://example.com")).toBe(false);
    expect(isDangerousUrl("mailto:a@b.com")).toBe(false);
    expect(isDangerousUrl("#map=abc123")).toBe(false);
    expect(isDangerousUrl("/relative/page")).toBe(false);
    expect(isDangerousUrl("example.com")).toBe(false);
  });
});

describe("isExportSafeUrl", () => {
  it("allows the export allowlist (http(s), mailto, tel, #, data:image)", () => {
    expect(isExportSafeUrl("https://example.com")).toBe(true);
    expect(isExportSafeUrl("http://example.com")).toBe(true);
    expect(isExportSafeUrl("mailto:a@b.com")).toBe(true);
    expect(isExportSafeUrl("tel:+15551234567")).toBe(true); // #11 hyperlink parity
    expect(isExportSafeUrl("#map=abc123")).toBe(true);
    expect(isExportSafeUrl("data:image/png;base64,AAAA")).toBe(true);
  });

  it("rejects dangerous and non-allowlisted schemes", () => {
    expect(isExportSafeUrl("javascript:alert(1)")).toBe(false);
    expect(isExportSafeUrl("data:text/html,x")).toBe(false);
    expect(isExportSafeUrl("vbscript:x")).toBe(false);
    expect(isExportSafeUrl("ftp://host/file")).toBe(false);
    expect(isExportSafeUrl("file:///etc/passwd")).toBe(false); // #11: file: deliberately excluded
    expect(isExportSafeUrl("/relative/page")).toBe(false);
  });
});

describe("withScheme", () => {
  it("completes a web or mail address typed without its scheme", () => {
    expect(withScheme("www.example.com")).toBe("https://www.example.com");
    expect(withScheme("example.org:8080/page?x=1")).toBe("https://example.org:8080/page?x=1");
    expect(withScheme("me@example.com")).toBe("mailto:me@example.com");
  });

  it("leaves everything else alone", () => {
    for (const url of [
      "https://a.test",
      "tel:+45",
      "#node=a.b",
      "/docs/a.html",
      "note",
      "./a.html",
    ])
      expect(withScheme(url)).toBe(url);
  });
});

describe("withScheme on hosts inside a network", () => {
  it.each([
    ["localhost:3000/x", "http://localhost:3000/x"],
    ["my_site.example.com", "https://my_site.example.com"],
    ["example.com./a", "https://example.com./a"],
    ["localhostess", "localhostess"],
  ])("%s", (typed, url) => {
    expect(withScheme(typed)).toBe(url);
  });
});
