/**
 * Blog — dated posts (content/posts/<year>/<date>-<slug>.md) plus an index
 * route. Posts are documents (they keep whatever permalink they were
 * migrated with), so the kernel's catch-all renders the detail view.
 *
 * Emits two files: the full posts (article HTML, loaded only on a post page)
 * and a slim index (metadata only) so list pages stay light.
 */

import { filesNextTo } from "../../config";
import type { WebPressPlugin } from "../../types";
import type { Post, PostIndex } from "./types";

const here = filesNextTo(import.meta.url);

export interface BlogOptions {
  /** URL of the post index. */
  indexPath?: string;
}

export function blog(options: BlogOptions = {}): WebPressPlugin {
  const { indexPath = "/blog" } = options;

  return {
    name: "blog",

    collections: [
      {
        name: "posts",
        dir: "posts",

        transform({ data, html }, ctx): Post {
          return {
            id: data.id as number,
            slug: data.slug as string,
            path: data.path as string,
            title: data.title as string,
            date: data.date as string,
            modified: (data.modified as string) ?? "",
            html,
            excerpt: (data.excerpt as string) ?? ctx.excerpt(html, 200),
            categories: (data.categories as string[]) ?? [],
            tags: (data.tags as string[]) ?? [],
            featuredImage: (data.featuredImage as string) ?? null,
          };
        },

        // Newest first.
        sort: (a: Post, b: Post) => b.date.localeCompare(a.date),

        output: (records: Post[]) => ({
          "posts.json": records,
          "posts-index.json": records.map((p): PostIndex => ({
            id: p.id,
            slug: p.slug,
            path: p.path,
            title: p.title,
            date: p.date,
            excerpt: p.excerpt,
            categories: p.categories,
            featuredImage: p.featuredImage,
          })),
        }),

        paths: (records: Post[]) =>
          records.map((p) => ({
            path: p.path,
            lastmod: (p.modified || p.date)?.slice(0, 10),
          })),
      },
    ],

    documents: [{ collection: "posts", component: here("./Document.tsx") }],

    routes: [
      {
        path: indexPath.replace(/^\//, ""),
        file: here("./BlogIndex.tsx"),
        prerender: [indexPath],
      },
    ],

    sections: [{ component: here("./HomeSection.tsx"), order: 30 }],
  };
}

export default blog;
