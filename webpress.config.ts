/**
 * The plugin list — the one file that decides what this site is.
 *
 * Batteries included by default: pages, blog, and events give you a
 * WordPress-shaped site out of the box. Remove a plugin and its content type,
 * routes, and generated files all go with it; add one and it wires itself in.
 */

import { defineConfig } from "./webpress/config";
import blog from "webpress/plugins/blog";
import events from "webpress/plugins/events";
import pages from "webpress/plugins/pages";
import sitemap from "webpress/plugins/sitemap";
import typography from "webpress/plugins/typography";

export default defineConfig({
  plugins: [
    // Pages resolve last among documents, so list them first only if you want
    // a page to be able to shadow a post's URL.
    pages({
      // These URLs belong to purpose-built routes (the theme's home page and
      // the plugin index routes below), so a page at the same path would be
      // listed twice.
      exclude: ["/", "/blog", "/calendar"],
    }),
    blog(),
    events(),
    sitemap(),
    // Renders the ASCII punctuation authors type (straight quotes, --, ...)
    // as real typography in the HTML. Source stays plain; output reads well.
    typography(),
  ],
});
