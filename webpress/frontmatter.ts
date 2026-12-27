/** Reads a content file: YAML frontmatter, and the Markdown below it. */

import matter from "gray-matter";
import { CORE_SCHEMA, load, mergeTag } from "js-yaml";

/**
 * Older YAML turns a date without quotes into a moment in UTC, which breaks the
 * build, and which the editor would save hours off. Dates here are text.
 */
const schema = CORE_SCHEMA.withTags(mergeTag);
const engines = {
  yaml: (text: string) => (load(text, { schema }) ?? {}) as object,
};

export function readFrontmatter(file: string): {
  data: Record<string, unknown>;
  content: string;
} {
  const { data, content } = matter(file, { engines });
  return { data, content: content.trim() };
}
