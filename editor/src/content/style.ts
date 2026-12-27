/** Applies the site's style rules to a file as it is saved. */

import {
  fixText,
  lintText,
  type LintFinding,
  type StyleRule,
} from "webpress/lint";
import { parseMarkdown, serializeMarkdown } from "./serialize";

/** A finding, with where it is as the person sees the file. */
export interface Finding extends Omit<LintFinding, "line"> {
  /** Line of the body, or null when it is in the fields above it. */
  line: number | null;
}

/** Text a style rule must not change: it is what the site links by. */
const ADDRESS_FIELDS = ["id", "slug", "path"];

/** `text` with every fix the rules suggest, and how many there were. */
export function fixStyle(
  text: string,
  rules: StyleRule[],
): { text: string; fixed: number } {
  const count = (t: string) => lintText(t, rules).length;
  const original = parseMarkdown(text).frontmatter;
  let next = fixText(text, rules);

  let safe: boolean;
  try {
    const { frontmatter } = parseMarkdown(next);
    safe = ADDRESS_FIELDS.every((f) => frontmatter[f] === original[f]);
  } catch {
    // The replacement broke the YAML, such as with a quote in a quoted title.
    safe = false;
  }
  if (!safe)
    next = serializeMarkdown(
      original,
      fixText(parseMarkdown(text).body, rules),
    );
  return { text: next, fixed: Math.max(0, count(text) - count(next)) };
}

/** Findings with line numbers in the file turned into lines of its body. */
export function inBody(text: string, findings: LintFinding[]): Finding[] {
  const { body } = parseMarkdown(text);
  const above = text.slice(0, text.lastIndexOf(body)).split("\n").length - 1;
  return findings.map((f) => ({
    ...f,
    line: f.line > above ? f.line - above : null,
  }));
}
