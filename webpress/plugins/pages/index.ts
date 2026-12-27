/**
 * Pages — flat, hierarchical content addressed by its own URL path
 * (content/pages/<url-path>.md). The WordPress "Page" post type.
 *
 * Registers no routes of its own: pages are documents, resolved by the
 * kernel's catch-all route.
 */

import { canonicalPath } from "../../paths";
import { filesNextTo } from "../../config";
import type { WebPressPlugin } from "../../types";
import type { Page } from "./types";

const here = filesNextTo(import.meta.url);

export interface PagesOptions {
  /** Paths owned by a purpose-built route, so they aren't double-listed. */
  exclude?: string[];
}

export function pages(options: PagesOptions = {}): WebPressPlugin {
  const excluded = new Set((options.exclude ?? []).map(canonicalPath));

  return {
    name: "pages",

    collections: [
      {
        name: "pages",
        dir: "pages",

        transform({ data, html }, ctx): Page {
          return {
            id: data.id as number,
            slug: data.slug as string,
            path: data.path as string,
            title: data.title as string,
            html,
            excerpt: ctx.excerpt(html, 200),
            parent: (data.parent as number) ?? 0,
            order: (data.order as number) ?? 0,
            modified: (data.modified as string) ?? "",
            featuredImage: (data.featuredImage as string) ?? null,
          };
        },

        sort: (a: Page, b: Page) => a.path.localeCompare(b.path),

        paths: (records: Page[]) =>
          records
            .filter((p) => !excluded.has(p.path))
            .map((p) => ({
              path: p.path,
              lastmod: p.modified?.slice(0, 10) || undefined,
            })),
      },
    ],

    documents: [{ collection: "pages", component: here("./Document.tsx") }],
  };
}

export default pages;
