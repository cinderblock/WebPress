import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readDocs } from "./content";

const render = async (md: string) => md;
let content: string;

const put = async (file: string, frontmatter: string) => {
  const path = join(content, file);
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, `---\n${frontmatter}\n---\n\nHello\n`);
};

beforeAll(async () => {
  content = await mkdtemp(join(tmpdir(), "webpress-"));
});
afterAll(() => rm(content, { recursive: true }));

describe("readDocs", () => {
  test("leaves out drafts, and drops the trailing slash from paths", async () => {
    await put("pages/about.md", "id: 1\npath: /about/");
    await put("pages/secret.md", "id: 2\npath: /secret\ndraft: true");
    await put("pages/open.md", "id: 3\npath: /open\ndraft: false");
    const docs = await readDocs(content, "pages", render);
    expect(docs.map((d) => d.data.path)).toEqual(["/about", "/open"]);
  });

  test("stops on two files with one id", async () => {
    await put("posts/a.md", "id: 9");
    await put("posts/b.md", "id: 9");
    expect(readDocs(content, "posts", render)).rejects.toThrow(
      "posts/b.md and posts/a.md both have id 9",
    );
  });

  test("reads dates as text, with or without quotes", async () => {
    await put(
      "events/a.md",
      "start: 2026-08-15 14:00:00\nend: '2026-08-15 18:00:00'\nskip: [2026-08-22]",
    );
    const [{ data }] = await readDocs(content, "events", render);
    expect(data).toEqual({
      start: "2026-08-15 14:00:00",
      end: "2026-08-15 18:00:00",
      skip: ["2026-08-22"],
    });
  });

  test("a missing folder has no docs", async () => {
    expect(await readDocs(content, "nope", render)).toEqual([]);
  });
});
