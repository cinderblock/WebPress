/**
 * The de-texturize step the importer applies with --normalize, and its
 * round trip through the typography plugin.
 *
 * The pair has to compose: import strips WordPress's render-time typography,
 * the build puts it back. If that round trip isn't stable, migrated content
 * would drift a little on every re-migration.
 */

import { describe, expect, test } from "bun:test";
import { createRenderer } from "webpress/markdown";
import typography from "webpress/plugins/typography";
import { fixText } from "./check-chars";

const ch = (code: number) => String.fromCodePoint(code);
const RIGHT_SINGLE = ch(0x2019);
const LEFT_DOUBLE = ch(0x201c);
const RIGHT_DOUBLE = ch(0x201d);
const EM_DASH = ch(0x2014);

const render = createRenderer([typography()]);

describe("--normalize (de-texturize on import)", () => {
  test("turns wptexturize output back into plain ASCII", () => {
    const fromWordPress = `It${RIGHT_SINGLE}s a ${LEFT_DOUBLE}quoted${RIGHT_DOUBLE} thing.`;
    expect(fixText(fromWordPress)).toBe(`It's a "quoted" thing.`);
  });

  test("leaves em dashes alone (house style, not an accident)", () => {
    const text = `Solidarity ${EM_DASH} always`;
    expect(fixText(text)).toBe(text);
  });

  test("round-trips: normalized import re-renders to the same typography", async () => {
    const fromWordPress = `It${RIGHT_SINGLE}s ${LEFT_DOUBLE}fine${RIGHT_DOUBLE}.`;
    const stored = fixText(fromWordPress);

    // What the reader sees after the typography plugin runs at build time.
    const rendered = await render(stored);
    expect(rendered).toBe(
      `<p>It${RIGHT_SINGLE}s ${LEFT_DOUBLE}fine${RIGHT_DOUBLE}.</p>`,
    );
  });

  test("re-migrating is stable (normalize is idempotent)", () => {
    const once = fixText(`${LEFT_DOUBLE}a${RIGHT_DOUBLE} b${RIGHT_SINGLE}c`);
    expect(fixText(once)).toBe(once);
  });

  test("normalized content passes the repo's own character check", async () => {
    const { findCharProblems } = await import("./check-chars");
    const stored = fixText(`${LEFT_DOUBLE}x${RIGHT_DOUBLE} y${RIGHT_SINGLE}z`);
    expect(findCharProblems([{ path: "content/x.md", text: stored }])).toEqual(
      [],
    );
  });

  test("decades survive the round trip (smartypants special-cases them)", async () => {
    const stored = fixText(`the ${RIGHT_SINGLE}90s were loud`);
    expect(stored).toBe("the '90s were loud");
    // Correctly a RIGHT single quote, not an opening one.
    expect(await render(stored)).toContain(ch(0x2019) + "90s");
  });

  test("KNOWN LOSS: other leading apostrophes become opening quotes", async () => {
    // Measured, not assumed: 'til and 'n' regress, while '90s above does not.
    // Documented rather than fixed — migrate authenticated to keep the real
    // source if a site leans on these.
    expect(await render(fixText(`${RIGHT_SINGLE}til dawn`))).toContain(
      ch(0x2018) + "til",
    );
    expect(await render(`rock 'n' roll`)).toContain(
      `rock ${ch(0x2018)}n${ch(0x2019)} roll`,
    );
  });

  test("KNOWN LOSS: feet/inches render as quotes, not primes", async () => {
    // 5'10" -> curly quotes rather than U+2032/U+2033 primes.
    const rendered = await render(`5'10" tall`);
    expect(rendered).toContain(`5${ch(0x2019)}10${ch(0x201d)}`);
  });
});
