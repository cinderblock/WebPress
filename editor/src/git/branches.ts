/** Branch names. */

import { slugify } from "../content/urls";

/**
 * A person's draft of `base`, such as draft/jane/master.
 *
 * One branch per person and base, so every file they edit builds one preview
 * and publishes together. Short, because the preview's hostname includes it and
 * a hostname's label stops at 63 characters.
 */
export function draftBranch(email: string, base: string): string {
  return `draft/${slugify(email.split("@")[0]) || "editor"}/${slugify(base)}`;
}

/** Whose draft a branch is, and of what. The base is in its slug form. */
export function parseDraftBranch(
  name: string,
): { who: string; base: string } | null {
  const m = /^draft\/([^/]+)\/([^/]+)$/.exec(name);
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
