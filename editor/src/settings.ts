/**
 * What the editor may change in a site: the site's own `webpress.editor.json`.
 *
 *   {
 *     "editable": ["content/pages/**\/*.md", "content/config/*.json"],
 *     "routes": ["/blog", "/calendar"]
 *   }
 *
 * `editable` is the write boundary, not a display filter. The editor commits as
 * a trusted GitHub App, and a preview build runs whatever is on the branch, so a
 * path it doesn't check could change the site's build.
 *
 * The file is always read from the production branch, so a draft can't widen its
 * own permissions, and the editor never edits it, whatever `editable` says.
 */

import { HttpError } from "./errors";

export const SETTINGS_PATH = "webpress.editor.json";

export interface EditorSettings {
  /** Globs of files the editor may read and write. `*` stays within a folder. */
  editable: string[];
  /** Addresses the site serves that no content file accounts for. */
  routes: string[];
}

export function parseSettings(text: string): EditorSettings {
  const bad = (why: string) =>
    new HttpError(500, `The site's ${SETTINGS_PATH} ${why}.`);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw bad(`isn't valid JSON: ${(e as Error).message}`);
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    throw bad("must be an object");

  const {
    $schema: _,
    editable,
    routes = [],
    ...rest
  } = raw as Record<string, unknown>;
  const strings = (v: unknown): v is string[] =>
    Array.isArray(v) && v.every((x) => typeof x === "string");
  if (!strings(editable))
    throw bad(`needs "editable", a list of file patterns`);
  if (!strings(routes))
    throw bad(`has "routes" that isn't a list of addresses`);
  const unknown = Object.keys(rest);
  if (unknown.length)
    throw bad(`has settings that don't exist: ${unknown.join(", ")}`);
  return { editable, routes };
}

/** `**` spans folders; `*` doesn't. Everything else is literal. */
function globToRegex(glob: string): RegExp {
  const source = glob
    .split(/(\*\*\/|\*\*|\*)/)
    .map((part) =>
      part === "**/"
        ? "(?:[^/]+/)*"
        : part === "**"
          ? ".*"
          : part === "*"
            ? "[^/]*"
            : part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"),
    )
    .join("");
  return new RegExp(`^${source}$`);
}

/** The kinds of file the editor has an editor for. */
export type FileKind = "markdown" | "json";
export function fileKind(path: string): FileKind | null {
  if (path.endsWith(".md")) return "markdown";
  if (path.endsWith(".json")) return "json";
  return null;
}

export function isEditable(path: string, settings: EditorSettings): boolean {
  if (path === SETTINGS_PATH || !fileKind(path)) return false;
  // Plain relative paths only. Folders starting with a dot (.github) hold the
  // repo's own machinery.
  if (/\s/.test(path) || path.split("/").some((s) => !s || s.startsWith(".")))
    return false;
  return settings.editable.some((glob) => globToRegex(glob).test(path));
}
