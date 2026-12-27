/**
 * Config helpers. `defineConfig` exists purely for type inference in
 * webpress.config.ts — it does no work.
 */

import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { WebPressConfig } from "./types";

export function defineConfig(config: WebPressConfig): WebPressConfig {
  return config;
}

/**
 * For a plugin to name its own component files, wherever it's installed:
 * `const here = filesNextTo(import.meta.url); here("./Document.tsx")`.
 */
export function filesNextTo(moduleUrl: string): (file: string) => string {
  return (file) => fileURLToPath(new URL(file, moduleUrl));
}

/**
 * `file` (absolute, or relative to the site's root) as seen from `dir`, with
 * forward slashes. Never absolute: route files are named in the published
 * build, which shouldn't mention folders on the machine that built it.
 */
export function pathFrom(dir: string, root: string, file: string): string {
  const path = relative(dir, resolve(root, file)).replaceAll("\\", "/");
  return path.startsWith(".") ? path : `./${path}`;
}

/** The site's root, given its `app/` directory. */
export const rootOf = (appDir: string) => dirname(appDir);
