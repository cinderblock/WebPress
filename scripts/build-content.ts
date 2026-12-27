/**
 * Entry point for `bun run build:content` — runs the plugin build.
 *
 * All the work lives in webpress/build.ts; this just loads the site's plugin
 * list and hands it over.
 */

import { join } from "node:path";
import config from "../webpress.config";
import { build } from "webpress/build";

await build(config, join(import.meta.dirname, ".."));
