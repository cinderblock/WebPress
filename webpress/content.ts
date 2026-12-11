/**
 * Content loading: read a `content/<dir>` tree of Markdown files, parse
 * frontmatter, render bodies to HTML. Collections consume the result.
 */

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import matter from "gray-matter";
import type { Renderer } from "./markdown";
import { canonicalPath } from "./paths";
import type { RawDoc } from "./types";

export const CONTENT_DIR = join(import.meta.dirname, "..", "content");
export const GENERATED_DIR = join(CONTENT_DIR, "generated");
export const ROOT_DIR = join(import.meta.dirname, "..");

/** Read + parse every .md under content/<dir>. Missing dir → no docs. */
export async function readDocs(
  dir: string,
  render: Renderer,
): Promise<RawDoc[]> {
  const root = join(CONTENT_DIR, dir);
  let entries: string[] = [];
  try {
    entries = (await readdir(root, { recursive: true })) as string[];
  } catch {
    return [];
  }
  const files = entries.filter((f) => f.endsWith(".md")).sort();
  return Promise.all(
    files.map(async (file) => {
      const parsed = matter(await readFile(join(root, file), "utf8"));
      const data = parsed.data as Record<string, unknown>;
      // One place for every collection: "/about/" in a file means "/about".
      if (typeof data.path === "string") data.path = canonicalPath(data.path);
      return {
        file,
        data,
        html: await render(parsed.content.trim()),
      };
    }),
  );
}

export const stripHtml = (s: string) =>
  s
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();

export function excerptFrom(html: string, length = 200): string {
  const text = stripHtml(html);
  return text.length > length ? text.slice(0, length) : text;
}
