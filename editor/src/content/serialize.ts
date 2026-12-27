/**
 * Reading and writing content files: YAML frontmatter and a Markdown body, in
 * the format the site build reads and the WordPress import writes.
 */

import matter from "gray-matter";
import { readFrontmatter } from "webpress/frontmatter";

export interface Parsed {
  frontmatter: Record<string, unknown>;
  body: string;
}

export function parseMarkdown(raw: string): Parsed {
  const { data, content } = readFrontmatter(raw);
  return { frontmatter: data, body: content };
}

/**
 * Characters GFM leaves off the end of a bare link. `<https://x/f.>` links the
 * dot and `https://x/f.` doesn't, so those keep their brackets.
 */
const TRIMMED_TAIL = /[.,;:!?*_~'")\]]$/;

/**
 * `<https://…>` back to a bare URL, outside code.
 *
 * The rich-text editor writes every bare URL in brackets. It renders the same,
 * but it would bury the real edit among changes to every link in the file.
 */
export function unwrapAutolinks(md: string): string {
  const unwrap = (s: string) =>
    s.replace(/<(https?:\/\/[^\s<>]+)>/g, (whole, url: string) =>
      TRIMMED_TAIL.test(url) ? whole : url,
    );
  // Odd pieces are the separators: fenced blocks, then inline code.
  return md
    .split(/(^(?:```|~~~)[\s\S]*?^(?:```|~~~)[^\n]*$)/gm)
    .map((chunk, i) =>
      i % 2
        ? chunk
        : chunk
            .split(/(`+[^`]*`+)/g)
            .map((piece, j) => (j % 2 ? piece : unwrap(piece)))
            .join(""),
    )
    .join("");
}

export function serializeMarkdown(
  frontmatter: Record<string, unknown>,
  body: string,
): string {
  return matter.stringify(`\n${unwrapAutolinks(body.trim())}\n`, frontmatter);
}
