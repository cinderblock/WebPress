/** Branch names. */

import { createHash } from "node:crypto";
import { slugify } from "../content/urls";

/**
 * A person's draft of `base`, such as draft/jane-1f0e5c/master.
 *
 * One branch per person and base, so every file they edit builds one preview
 * and publishes together. Short, because the preview's hostname includes it and
 * a hostname's label stops at 63 characters. The end of the name is from the
 * whole email, so that Janes at different addresses have drafts of their own.
 */
export function draftBranch(email: string, base: string): string {
  const name = slugify(email.split("@")[0]) || "editor";
  const mark = createHash("sha256").update(email).digest("hex").slice(0, 6);
  return `draft/${name}-${mark}/${slugify(base)}`;
}

/** Whose draft a branch is, and of what. The base is in its slug form. */
export function parseDraftBranch(
  name: string,
): { who: string; base: string } | null {
  const m = /^draft\/([^/]+?)(?:-[0-9a-f]{6})?\/([^/]+)$/.exec(name);
  return m && { who: m[1], base: m[2] };
}

/** Plain branch names only, since these come from the browser. */
export function validBranchName(name: unknown): name is string {
  return (
    typeof name === "string" &&
    /^[A-Za-z0-9][\w./-]{0,80}$/.test(name) &&
    !/\.\.|\/\/|\/\.|\.\/|\/$|\.$|\.lock(?:\/|$)/.test(name)
  );
}
