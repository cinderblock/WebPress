/**
 * Typography — renders plain ASCII punctuation as proper typography.
 *
 * Authors type straight quotes, `--`, and `...`; readers get curly quotes,
 * dashes, and ellipses. This is what makes the ASCII-quotes rule enforced by
 * `bun run check:chars` a formatting convention rather than a downgrade: the
 * SOURCE stays greppable, diffable, and immune to editors that silently swap
 * in curly quotes, while the OUTPUT still reads like it was typeset.
 *
 * (WordPress does the same thing with wptexturize — just at request time,
 * on every page view, forever.)
 *
 * Only text nodes are touched: code spans, fenced blocks, and the raw-HTML
 * islands in content pass through untouched.
 */

import remarkSmartypants from "remark-smartypants";
import type { WebPressPlugin } from "../../webpress/types";

export interface TypographyOptions {
  /** Convert straight quotes to curly. */
  quotes?: boolean;
  /** Convert -- and --- to en/em dashes. */
  dashes?: boolean | "oldschool" | "inverted";
  /** Convert ... to a proper ellipsis. */
  ellipses?: boolean;
}

export function typography(options: TypographyOptions = {}): WebPressPlugin {
  const { quotes = true, dashes = true, ellipses = true } = options;

  return {
    name: "typography",
    markdown: {
      remark: [[remarkSmartypants, { quotes, dashes, ellipses }]],
    },
  };
}

export default typography;
