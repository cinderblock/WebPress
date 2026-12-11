/**
 * Markdown → HTML for the build.
 *
 * remark + GFM, with rehype-raw so raw-HTML blocks in content (embeds,
 * iframes, styled divs — anything Markdown can't express) pass through.
 * Plugins extend this via their `markdown` hook, which is how WebPress
 * inherits the whole remark/rehype ecosystem for free. Internal links lose
 * WordPress's trailing slash (see paths.ts).
 */

import type { Element, Root } from "hast";
import rehypeRaw from "rehype-raw";
import rehypeStringify from "rehype-stringify";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import { canonicalHref } from "./paths";
import type { WebPressPlugin } from "./types";

/** Canonical paths on every root-relative `<a href>`, raw HTML included. */
function rehypeCanonicalLinks() {
  return (tree: Root) => {
    visit(tree, "element", (node: Element) => {
      const href = node.properties.href;
      if (node.tagName === "a" && typeof href === "string") {
        node.properties.href = canonicalHref(href);
      }
    });
  };
}

export type Renderer = (markdown: string) => Promise<string>;

/** Build the shared processor, applying every plugin's markdown contributions. */
export function createRenderer(plugins: WebPressPlugin[]): Renderer {
  let processor = unified().use(remarkParse).use(remarkGfm);

  for (const p of plugins) {
    if (p.markdown?.remark) processor = processor.use(p.markdown.remark);
  }

  // remark → rehype: everything after this point operates on HTML nodes.
  let html = processor
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw)
    .use(rehypeCanonicalLinks);

  for (const p of plugins) {
    if (p.markdown?.rehype) html = html.use(p.markdown.rehype);
  }

  const final = html.use(rehypeStringify, { allowDangerousHtml: true });

  return async (markdown: string) =>
    String(await final.process(markdown)).trim();
}
