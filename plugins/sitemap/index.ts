/**
 * sitemap.xml + robots.txt.
 *
 * The smallest possible plugin: no content of its own, just an `emit` hook
 * over every path the rest of the build produced.
 */

import type { WebPressPlugin } from "../../webpress/types";

export interface SitemapOptions {
  /** Emit robots.txt alongside the sitemap. */
  robots?: boolean;
}

export function sitemap(options: SitemapOptions = {}): WebPressPlugin {
  const { robots = true } = options;

  return {
    name: "sitemap",

    emit({ siteUrl, paths }) {
      // Stable order, one entry per URL (a path can be claimed by both a
      // route and a collection).
      const seen = new Map<string, string | undefined>();
      for (const p of paths) {
        if (!seen.has(p.path) || (p.lastmod && !seen.get(p.path))) {
          seen.set(p.path, p.lastmod);
        }
      }

      const urls = [...seen.entries()].sort(([a], [b]) => a.localeCompare(b));

      const xml =
        `<?xml version="1.0" encoding="UTF-8"?>\n` +
        `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
        urls
          .map(
            ([path, lastmod]) =>
              `  <url><loc>${siteUrl}${path}</loc>` +
              (lastmod ? `<lastmod>${lastmod}</lastmod>` : "") +
              `</url>`,
          )
          .join("\n") +
        `\n</urlset>\n`;

      const files = [{ path: "public/sitemap.xml", content: xml }];

      if (robots) {
        files.push({
          path: "public/robots.txt",
          content: `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}/sitemap.xml\n`,
        });
      }

      return files;
    },
  };
}

export default sitemap;
