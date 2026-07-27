/**
 * Pages — flat, hierarchical content addressed by its own URL path
 * (content/pages/<url-path>.md). The WordPress "Page" post type.
 *
 * Registers no routes of its own: pages are documents, resolved by the
 * kernel's catch-all route.
 */

import type { WebPressPlugin } from "../../webpress/types";
import type { Page } from "./types";

export interface PagesOptions {
  /** Paths owned by a purpose-built route, so they aren't double-listed. */
  exclude?: string[];
}

const normalize = (p: string) => (p === "/" ? p : p.replace(/\/$/, ""));

export function pages(options: PagesOptions = {}): WebPressPlugin {
  const excluded = new Set((options.exclude ?? []).map(normalize));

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
            .filter((p) => !excluded.has(normalize(p.path)))
            .map((p) => ({
              path: p.path,
              lastmod: p.modified?.slice(0, 10) || undefined,
            })),
      },
    ],

    documents: [
      { collection: "pages", component: "plugins/pages/Document.tsx" },
    ],
  };
}

export default pages;
