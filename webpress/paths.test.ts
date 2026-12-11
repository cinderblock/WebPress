import { describe, expect, test } from "bun:test";
import { createRenderer } from "./markdown";
import { canonicalHref, canonicalPath } from "./paths";

describe("canonicalPath", () => {
  test("drops a trailing slash", () => {
    expect(canonicalPath("/about/")).toBe("/about");
    expect(canonicalPath("/2026/07/24/hello/")).toBe("/2026/07/24/hello");
    expect(canonicalPath("/about")).toBe("/about");
  });

  test("keeps the root and adds a leading slash", () => {
    expect(canonicalPath("/")).toBe("/");
    expect(canonicalPath("")).toBe("/");
    expect(canonicalPath("about/")).toBe("/about");
  });
});

describe("canonicalHref", () => {
  test("keeps a query and fragment", () => {
    expect(canonicalHref("/about/#team")).toBe("/about#team");
    expect(canonicalHref("/blog/?page=2")).toBe("/blog?page=2");
    expect(canonicalHref("/#top")).toBe("/#top");
  });

  test("leaves other links alone", () => {
    for (const href of [
      "https://example.com/about/",
      "//example.com/about/",
      "about/",
      "#team",
      "mailto:a@example.com",
    ]) {
      expect(canonicalHref(href)).toBe(href);
    }
  });
});

describe("rendered content", () => {
  test("internal links lose the trailing slash, raw HTML included", async () => {
    const html = await createRenderer([])(
      '[About](/about/) and <a href="/docs/x/#y">x</a> and [ext](https://example.com/a/)',
    );
    expect(html).toContain('href="/about"');
    expect(html).toContain('href="/docs/x#y"');
    expect(html).toContain('href="https://example.com/a/"');
  });
});
