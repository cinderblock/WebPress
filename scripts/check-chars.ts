/**
 * Character hygiene for tracked text files.
 *
 * Two classes of character cause trouble, and neither is visible in review:
 *
 *   1. "Smart" quotes and primes. macOS (and several editors) silently
 *      substitute ' " for ' " as you type. In code they break string
 *      literals or hide in comments; in prose they make identical-looking
 *      text differ byte-for-byte, so diffs and greps stop matching.
 *   2. Invisible characters — non-breaking spaces, zero-width spaces, BOMs,
 *      soft hyphens, and bidirectional overrides. These produce diffs nobody
 *      can see; the bidi ones are the "Trojan Source" class, where displayed
 *      code differs from what the compiler reads.
 *
 * This is a DENYLIST, not an ASCII rule. Em dashes, ellipses, accented
 * letters, and emoji are all legitimate house style here (199 em dashes and
 * counting) and are deliberately left alone. Authors write ASCII quotes and
 * the typography plugin renders them as proper curly quotes in the HTML —
 * so the source stays greppable and the output still reads well.
 *
 * Usage: bun run scripts/check-chars.ts [--fix]
 *
 * Note: every banned character here is referenced by code point, never as a
 * literal — otherwise this file (and its tests) would flag themselves.
 */

import { join } from "node:path";

export interface CharProblem {
  path: string;
  line: number;
  column: number;
  rule: string;
  detail: string;
  /** Replacement for --fix; empty string means "delete". */
  fix: string;
}

interface BannedChar {
  code: number;
  name: string;
  rule: string;
  fix: string;
}

const SPACE = String.fromCodePoint(0x20);

/**
 * Curly quotes and primes → their ASCII equivalents. Autocorrect artifacts
 * essentially every time they appear in a repo like this one.
 */
const SMART_QUOTES: BannedChar[] = [
  {
    code: 0x2018,
    name: "left single quotation mark",
    fix: "'",
    rule: "smart-quote",
  },
  {
    code: 0x2019,
    name: "right single quotation mark (or apostrophe)",
    fix: "'",
    rule: "smart-quote",
  },
  {
    code: 0x201a,
    name: "single low quotation mark",
    fix: "'",
    rule: "smart-quote",
  },
  {
    code: 0x201b,
    name: "single high-reversed quotation mark",
    fix: "'",
    rule: "smart-quote",
  },
  {
    code: 0x201c,
    name: "left double quotation mark",
    fix: '"',
    rule: "smart-quote",
  },
  {
    code: 0x201d,
    name: "right double quotation mark",
    fix: '"',
    rule: "smart-quote",
  },
  {
    code: 0x201e,
    name: "double low quotation mark",
    fix: '"',
    rule: "smart-quote",
  },
  {
    code: 0x201f,
    name: "double high-reversed quotation mark",
    fix: '"',
    rule: "smart-quote",
  },
  { code: 0x2032, name: "prime", fix: "'", rule: "smart-quote" },
  { code: 0x2033, name: "double prime", fix: '"', rule: "smart-quote" },
];

/** Characters that render as nothing (or as a normal space) but aren't. */
const INVISIBLE: BannedChar[] = [
  {
    code: 0x00a0,
    name: "non-breaking space",
    fix: SPACE,
    rule: "invisible-character",
  },
  { code: 0x00ad, name: "soft hyphen", fix: "", rule: "invisible-character" },
  {
    code: 0x200b,
    name: "zero-width space",
    fix: "",
    rule: "invisible-character",
  },
  {
    code: 0x200c,
    name: "zero-width non-joiner",
    fix: "",
    rule: "invisible-character",
  },
  {
    code: 0x200d,
    name: "zero-width joiner",
    fix: "",
    rule: "invisible-character",
  },
  { code: 0x2060, name: "word joiner", fix: "", rule: "invisible-character" },
  {
    code: 0xfeff,
    name: "byte order mark / zero-width no-break space",
    fix: "",
    rule: "invisible-character",
  },
];

/**
 * Bidirectional controls. These can reorder how source is DISPLAYED without
 * changing what the compiler sees ("Trojan Source", CVE-2021-42574), so they
 * are always removed, never "fixed" to something visible.
 */
const BIDI: BannedChar[] = [
  0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067,
  0x2068, 0x2069,
].map((code) => ({
  code,
  name: `bidirectional control U+${code.toString(16).toUpperCase()}`,
  fix: "",
  rule: "bidi-control",
}));

const BANNED = new Map<number, BannedChar>(
  [...SMART_QUOTES, ...INVISIBLE, ...BIDI].map((c) => [c.code, c]),
);

export interface TextFile {
  path: string;
  text: string;
}

export function findCharProblems(files: TextFile[]): CharProblem[] {
  const problems: CharProblem[] = [];

  for (const { path, text } of files) {
    const lines = text.split("\n");
    for (const [index, line] of lines.entries()) {
      // Iterate code points, but report columns in code units so editors
      // and `grep -n` agree with the number.
      let column = 1;
      for (const ch of line) {
        const banned = BANNED.get(ch.codePointAt(0)!);
        if (banned) {
          const hex = banned.code.toString(16).toUpperCase().padStart(4, "0");
          const suggestion =
            banned.fix === ""
              ? "remove it"
              : `use ${JSON.stringify(banned.fix)} instead`;
          problems.push({
            path,
            line: index + 1,
            column,
            rule: banned.rule,
            detail: `U+${hex} ${banned.name} — ${suggestion}`,
            fix: banned.fix,
          });
        }
        column += ch.length;
      }
    }
  }

  return problems;
}

/** Apply every fix for a file. Safe to run repeatedly. */
export function fixText(text: string): string {
  let out = "";
  for (const ch of text) {
    const banned = BANNED.get(ch.codePointAt(0)!);
    out += banned ? banned.fix : ch;
  }
  return out;
}

// ---- CLI --------------------------------------------------------------------

if (import.meta.main) {
  const root = join(import.meta.dirname, "..");
  const proc = Bun.spawnSync(["git", "ls-files", "-z"], { cwd: root });

  if (proc.exitCode !== 0) {
    console.error("check-chars: `git ls-files` failed — not a git repo?");
    process.exit(2);
  }

  const paths = new TextDecoder()
    .decode(proc.stdout)
    .split("\0")
    .filter(Boolean);

  const files: TextFile[] = [];
  for (const path of paths) {
    const bytes = await Bun.file(join(root, path)).arrayBuffer();
    const view = new Uint8Array(bytes);
    // Skip binaries the same way git does: a NUL byte early in the file.
    if (view.subarray(0, 8000).includes(0)) continue;
    files.push({ path, text: new TextDecoder().decode(view) });
  }

  const shouldFix = process.argv.includes("--fix");
  const problems = findCharProblems(files);

  if (problems.length === 0) {
    console.log(`check-chars: ${files.length} text files are clean`);
    process.exit(0);
  }

  if (shouldFix) {
    const touched = new Set(problems.map((p) => p.path));
    for (const path of touched) {
      const file = files.find((f) => f.path === path)!;
      await Bun.write(join(root, path), fixText(file.text));
    }
    console.log(
      `check-chars: fixed ${problems.length} character(s) in ${touched.size} file(s)`,
    );
    process.exit(0);
  }

  const label = problems.length === 1 ? "problem" : "problems";
  console.error(`check-chars: ${problems.length} ${label} found:\n`);
  for (const p of problems) {
    console.error(
      `  ${p.path}:${p.line}:${p.column}\n    [${p.rule}] ${p.detail}\n`,
    );
  }
  console.error("Run `bun run check:chars --fix` to apply the fixes.");
  process.exit(1);
}
