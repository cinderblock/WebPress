/**
 * Route assembly. Imported by app/routes.ts (which React Router evaluates at
 * config-load time) so plugin routes need no codegen — webpress.config.ts is
 * a static module graph.
 *
 * Ordering matters: plugin routes come first, then the kernel's document
 * route, which is a `*` splat and must stay last so it only catches what
 * nothing else claimed.
 */

import { index, route, type RouteConfigEntry } from "@react-router/dev/routes";
import { pathFrom, rootOf } from "./config";
import type { WebPressConfig } from "./types";

/** The theme's landing page — part of the site, not a plugin. */
const HOME_ROUTE = "routes/home.tsx";
/** The kernel's catch-all document route (pages, posts, anything with a path). */
const DOCUMENT_ROUTE = "routes/document.tsx";

/** URLs the kernel always prerenders, regardless of plugins. */
export const KERNEL_PATHS = ["/"];

/** @param appDir The site's `app/` directory, which route files are named from. */
export function collectRoutes(
  config: WebPressConfig,
  appDir: string,
): RouteConfigEntry[] {
  const entries: RouteConfigEntry[] = [index(HOME_ROUTE)];

  for (const plugin of config.plugins) {
    for (const r of plugin.routes ?? []) {
      const file = pathFrom(appDir, rootOf(appDir), r.file);
      if (r.index) {
        entries.push(index(file));
      } else if (r.path) {
        entries.push(route(r.path, file));
      } else {
        throw new Error(
          `Plugin "${plugin.name}" contributed a route with neither path nor index`,
        );
      }
    }
  }

  entries.push(route("*", DOCUMENT_ROUTE));
  return entries;
}

/** Literal URLs the kernel and plugin routes ask to have prerendered. */
export function routePrerenderPaths(config: WebPressConfig): string[] {
  return [
    ...KERNEL_PATHS,
    ...config.plugins.flatMap((p) =>
      (p.routes ?? []).flatMap((r) => r.prerender ?? []),
    ),
  ];
}
