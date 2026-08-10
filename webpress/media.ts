/**
 * The site's media policy — ONE definition of "what size do we serve?",
 * shared by everything that accepts an image.
 *
 * There are two producers of images and they must agree:
 *
 *   1. Migration (`scripts/fetch-media.ts`), which resizes with sharp in Bun.
 *   2. The editor, where a member drops a photo into a post. That resize has
 *      to happen in the BROWSER (sharp is a native module and cannot run in
 *      a Cloudflare Worker), so it is a different implementation of the same
 *      policy — which is exactly why the policy lives here as data instead of
 *      as constants in one script.
 *
 * Raising `maxDimension` later is a deliberate, reviewable edit to
 * content/config/media.json, not a flag someone remembers to pass.
 */

import policy from "../content/config/media.json";

export interface ArchivePolicy {
  /**
   * Keep untouched originals. Downscaling is irreversible, and for an upload
   * the original exists only on the uploader's device — once it is resized
   * and committed, the full-resolution copy is gone unless it was kept.
   */
  keepOriginals: boolean;
  /** Where originals are written. Gitignored; sync it somewhere durable. */
  dir: string;
  /**
   * Durable destination the staging dir syncs to. R2 was chosen: free at
   * this scale, same account as the deploy, and the Worker can mint signed
   * upload URLs so bytes never pass through it.
   */
  remote?: string;
}

export interface MediaPolicy {
  /** Longest edge, in pixels, of what gets served. */
  maxDimension: number;
  /** JPEG/WebP quality when re-encoding. */
  quality: number;
  /**
   * Hard ceiling per file. Cloudflare Workers Static Assets refuses anything
   * larger, so this is a platform limit rather than a preference.
   */
  maxMib: number;
  archive: ArchivePolicy;
}

export const MEDIA: MediaPolicy = policy as MediaPolicy;

/** Does this image need resizing under the policy? */
export function needsResize(
  width: number,
  height: number,
  bytes: number,
  media: MediaPolicy = MEDIA,
): boolean {
  const ONE_MIB = 1048576;
  return Math.max(width, height) > media.maxDimension || bytes > ONE_MIB;
}

/** Target box for an image, preserving aspect ratio and never enlarging. */
export function targetSize(
  width: number,
  height: number,
  media: MediaPolicy = MEDIA,
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= media.maxDimension) return { width, height };
  const scale = media.maxDimension / longest;
  return {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  };
}
