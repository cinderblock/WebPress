/**
 * Config helpers. `defineConfig` exists purely for type inference in
 * webpress.config.ts — it does no work.
 */

import type { WebPressConfig } from "./types";

export function defineConfig(config: WebPressConfig): WebPressConfig {
  return config;
}

/** Repo-root-relative path → the form React Router wants (relative to app/). */
export function toAppRelative(file: string): string {
  return file.startsWith(".") ? file : `../${file}`;
}
