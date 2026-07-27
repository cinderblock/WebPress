/**
 * Windows-safety check for tracked paths.
 *
 * Linux and macOS happily accept filenames that Windows cannot check out at
 * all — a `con.md`, an `aux/` directory, a colon in a name, or two files
 * differing only in case. The contributor who adds one sees nothing wrong;
 * the Windows user gets a checkout that fails or silently drops files. This
 * runs in CI and pre-commit so the mistake is caught where it's made.
 *
 * Checks (over `git ls-files`, i.e. what others will actually check out):
 *   - reserved device names (CON, NUL, COM1, LPT1, … with any extension)
 *   - characters Windows forbids: < > : " | ? * and control codes
 *   - segments ending in a dot or space (Windows silently strips them)
 *   - paths colliding case-insensitively (can't coexist on NTFS/APFS)
 *   - `Index.tsx`-style names that shadow a directory's `index` on
 *     case-insensitive filesystems (this one bit us for real — a directory
 *     import resolved to the route component instead of the module)
 *   - paths long enough to risk the 260-char MAX_PATH limit
 *
 * Usage: bun run scripts/check-paths.ts
 */

import { join } from "node:path";

export interface PathProblem {
  path: string;
  rule: string;
  detail: string;
}

/** Names Windows reserves as devices, in any directory, with any extension. */
const RESERVED_NAMES = new Set([
  "con",
  "prn",
  "aux",
  "nul",
  ...Array.from({ length: 10 }, (_, i) => `com${i}`),
  ...Array.from({ length: 10 }, (_, i) => `lpt${i}`),
]);

/**
 * Punctuation Windows forbids in a filename. Space and hyphen are legal and
 * deliberately absent. Control characters are checked separately by code
 * point, so this file stays free of escape sequences.
 */
const ILLEGAL_PUNCTUATION = /[<>:"|?*]/;

/** Highest code point Windows rejects as a control character. */
const LAST_CONTROL_CHAR = 0x1f;

/**
 * Repo-relative length that starts risking MAX_PATH once a checkout prefix
 * like C:\Users\someone\src\project\ is added.
 */
const MAX_LENGTH = 200;

function firstControlChar(segment: string): string | undefined {
  return [...segment].find((ch) => ch.charCodeAt(0) <= LAST_CONTROL_CHAR);
}

export function findPathProblems(paths: string[]): PathProblem[] {
  const problems: PathProblem[] = [];

  for (const path of paths) {
    for (const segment of path.split("/")) {
      if (!segment) continue;

      const stem = segment.split(".")[0]!.toLowerCase();
      if (RESERVED_NAMES.has(stem)) {
        problems.push({
          path,
          rule: "reserved-name",
          detail: `"${segment}" uses the reserved device name "${stem.toUpperCase()}" — Windows cannot create this file`,
        });
      }

      const illegal = segment.match(ILLEGAL_PUNCTUATION)?.[0];
      if (illegal) {
        problems.push({
          path,
          rule: "illegal-character",
          detail: `"${segment}" contains "${illegal}", which Windows forbids in filenames`,
        });
      }

      const control = firstControlChar(segment);
      if (control) {
        const code = control.charCodeAt(0).toString(16).padStart(2, "0");
        problems.push({
          path,
          rule: "control-character",
          detail: `"${segment}" contains control character 0x${code}, which Windows forbids in filenames`,
        });
      }

      if (/[ .]$/.test(segment)) {
        problems.push({
          path,
          rule: "trailing-dot-or-space",
          detail: `"${segment}" ends in a dot or space — Windows silently strips these, so the name won't round-trip`,
        });
      }
    }

    if (path.length > MAX_LENGTH) {
      problems.push({
        path,
        rule: "path-too-long",
        detail: `${path.length} chars; keep repo-relative paths under ${MAX_LENGTH} to stay clear of the 260-char MAX_PATH limit`,
      });
    }
  }

  problems.push(...findCaseCollisions(paths));
  problems.push(...findIndexShadowing(paths));

  return problems;
}

/** Paths that differ only by case can't coexist in a Windows checkout. */
function findCaseCollisions(paths: string[]): PathProblem[] {
  const byLower = new Map<string, string[]>();
  for (const path of paths) {
    const key = path.toLowerCase();
    byLower.set(key, [...(byLower.get(key) ?? []), path]);
  }

  return [...byLower.values()]
    .filter((group) => group.length > 1)
    .flatMap((group) =>
      group.map((path) => ({
        path,
        rule: "case-collision",
        detail: `collides case-insensitively with ${group
          .filter((p) => p !== path)
          .map((p) => `"${p}"`)
          .join(", ")} — only one can exist in a Windows checkout`,
      })),
    );
}

/**
 * A file whose stem case-insensitively equals "index" but isn't spelled
 * `index` resolves AS the directory's index on Windows and macOS, so
 * `import x from "./some-dir"` silently loads the wrong module. Likewise two
 * `index.*` files in one directory make that import ambiguous.
 */
function findIndexShadowing(paths: string[]): PathProblem[] {
  const problems: PathProblem[] = [];
  const indexesByDir = new Map<string, string[]>();

  for (const path of paths) {
    const slash = path.lastIndexOf("/");
    const dir = slash === -1 ? "." : path.slice(0, slash);
    const name = path.slice(slash + 1);
    const stem = name.split(".")[0]!;

    if (stem.toLowerCase() !== "index") continue;

    indexesByDir.set(dir, [...(indexesByDir.get(dir) ?? []), path]);

    if (stem !== "index") {
      const suggestion = `${dir.split("/").pop()}-index`;
      problems.push({
        path,
        rule: "index-shadowing",
        detail: `"${name}" resolves as this directory's index on case-insensitive filesystems, so importing "${dir}" loads it instead of index.* — rename it (e.g. "${suggestion}")`,
      });
    }
  }

  for (const [dir, group] of indexesByDir) {
    if (group.length > 1) {
      problems.push({
        path: group[0]!,
        rule: "ambiguous-index",
        detail: `${dir} has multiple index files (${group
          .map((p) => p.slice(p.lastIndexOf("/") + 1))
          .join(", ")}) — a directory import can't pick between them`,
      });
    }
  }

  return problems;
}

// ---- CLI --------------------------------------------------------------------

if (import.meta.main) {
  // Always list from the repo root, so the check covers everything no matter
  // which directory it was invoked from.
  const proc = Bun.spawnSync(["git", "ls-files", "-z"], {
    cwd: join(import.meta.dirname, ".."),
  });

  if (proc.exitCode !== 0) {
    console.error("check-paths: `git ls-files` failed — not a git repo?");
    process.exit(2);
  }

  const paths = new TextDecoder()
    .decode(proc.stdout)
    .split("\0")
    .filter(Boolean);

  const problems = findPathProblems(paths);

  if (problems.length === 0) {
    console.log(`check-paths: ${paths.length} tracked paths are Windows-safe`);
    process.exit(0);
  }

  const label = problems.length === 1 ? "problem" : "problems";
  console.error(
    `check-paths: ${problems.length} ${label} that would break a Windows checkout:\n`,
  );
  for (const p of problems) {
    console.error(`  ${p.path}\n    [${p.rule}] ${p.detail}\n`);
  }
  process.exit(1);
}
