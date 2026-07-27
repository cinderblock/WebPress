/**
 * Tests for the Windows path checker. Run with `bun run test:unit`.
 *
 * These matter more than most: the checker only ever runs on a clean repo, so
 * a rule that silently stopped matching would look exactly like success.
 */

import { describe, expect, test } from "bun:test";
import { findPathProblems } from "./check-paths";

const rules = (paths: string[]) =>
  findPathProblems(paths)
    .map((p) => p.rule)
    .sort();

describe("findPathProblems", () => {
  test("accepts ordinary paths", () => {
    expect(
      findPathProblems([
        "app/routes/home.tsx",
        "content/posts/2026/2026-07-24-hello-webpress.md",
        "plugins/blog/index.ts",
        "plugins/blog/BlogIndex.tsx",
        "README.md",
        ".github/workflows/ci.yml",
      ]),
    ).toEqual([]);
  });

  test("flags reserved device names, with or without an extension", () => {
    expect(rules(["content/pages/con.md"])).toEqual(["reserved-name"]);
    expect(rules(["aux"])).toEqual(["reserved-name"]);
    expect(rules(["src/COM1.ts"])).toEqual(["reserved-name"]);
    expect(rules(["nul/index.ts"])).toEqual(["reserved-name"]);
    // A reserved name only counts as a whole segment stem.
    expect(rules(["src/console.ts", "src/auxiliary.ts"])).toEqual([]);
  });

  test("flags characters Windows forbids", () => {
    expect(rules(['app/what"s.ts'])).toEqual(["illegal-character"]);
    expect(rules(["app/a:b.ts"])).toEqual(["illegal-character"]);
    expect(rules(["app/wild*.ts"])).toEqual(["illegal-character"]);
    expect(rules(["app/a|b.ts"])).toEqual(["illegal-character"]);
    // Spaces and hyphens are legal and must not be flagged.
    expect(rules(["content/pages/my page-two.md"])).toEqual([]);
  });

  test("flags control characters", () => {
    expect(rules([`app/a${String.fromCharCode(9)}b.ts`])).toEqual([
      "control-character",
    ]);
  });

  test("flags trailing dots and spaces", () => {
    expect(rules(["app/weird./file.ts"])).toEqual(["trailing-dot-or-space"]);
    expect(rules(["app/trailing .ts"])).toEqual([]);
    expect(rules(["app/trailing "])).toEqual(["trailing-dot-or-space"]);
  });

  test("flags case-insensitive collisions", () => {
    const found = findPathProblems(["docs/Readme.md", "docs/readme.md"]);
    expect(found.map((p) => p.rule)).toEqual([
      "case-collision",
      "case-collision",
    ]);
    expect(found[0]!.detail).toContain("readme.md");
  });

  test("flags an Index.tsx that shadows a directory import", () => {
    // The real bug: `import blog from "./plugins/blog"` loaded Index.tsx.
    const found = findPathProblems([
      "plugins/blog/index.ts",
      "plugins/blog/Index.tsx",
    ]);
    expect(found.map((p) => p.rule).sort()).toEqual([
      "ambiguous-index",
      "index-shadowing",
    ]);
  });

  test("flags a lone Index.tsx even with no sibling index", () => {
    expect(rules(["plugins/blog/Index.tsx"])).toEqual(["index-shadowing"]);
  });

  test("allows index files in different directories", () => {
    expect(rules(["plugins/blog/index.ts", "plugins/events/index.ts"])).toEqual(
      [],
    );
  });

  test("flags overly long paths", () => {
    const long = "content/pages/" + "a".repeat(200) + ".md";
    expect(rules([long])).toEqual(["path-too-long"]);
  });
});
