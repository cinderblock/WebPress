/**
 * Typography plugin, exercised through the real kernel renderer — which also
 * makes it the integration test for the `markdown` plugin hook.
 *
 * The load-bearing guarantee is the NEGATIVE one: prose gets typeset, but
 * code spans, fenced blocks, and raw HTML must survive byte-for-byte. A
 * curly quote inside a shell command in the docs would be copy-pasted by a
 * reader and fail.
 */

import { describe, expect, test } from "bun:test";
import { createRenderer } from "../../webpress/markdown";
import typography from "./index";

const ch = (code: number) => String.fromCodePoint(code);
const RIGHT_SINGLE = ch(0x2019);
const LEFT_DOUBLE = ch(0x201c);
const RIGHT_DOUBLE = ch(0x201d);
const EM_DASH = ch(0x2014);
const ELLIPSIS = ch(0x2026);

const render = createRenderer([typography()]);
const plain = createRenderer([]);

describe("typography plugin", () => {
  test("curls quotes and apostrophes in prose", async () => {
    const html = await render(`It's a "quoted" word.`);
    expect(html).toBe(
      `<p>It${RIGHT_SINGLE}s a ${LEFT_DOUBLE}quoted${RIGHT_DOUBLE} word.</p>`,
    );
  });

  test("converts -- and ... to dashes and an ellipsis", async () => {
    const html = await render(`Wait -- really...`);
    expect(html).toContain(EM_DASH);
    expect(html).toContain(ELLIPSIS);
  });

  test("leaves inline code alone", async () => {
    const html = await render('Run `bun run build --flag="x"` now.');
    expect(html).toContain(`<code>bun run build --flag="x"</code>`);
  });

  test("leaves fenced code blocks alone", async () => {
    const md = ["```sh", `echo "it's fine" -- ...`, "```"].join("\n");
    const html = await render(md);
    expect(html).toContain(`echo "it's fine" -- ...`);
  });

  test("leaves raw HTML attributes alone", async () => {
    // rehype-stringify normalizes attribute delimiters to double quotes;
    // what matters is that no attribute picks up a CURLY quote, which would
    // break the markup.
    const html = await render(`<a href="/x" data-k='v'>link</a>`);
    expect(html).toContain(`href="/x"`);
    expect(html).toContain(`data-k="v"`);
    const curly = [0x2018, 0x2019, 0x201c, 0x201d];
    expect([...html].some((c) => curly.includes(c.codePointAt(0)!))).toBe(
      false,
    );
  });

  test("does nothing unless the plugin is enabled", async () => {
    const md = `It's "plain".`;
    expect(await plain(md)).toBe(`<p>It's "plain".</p>`);
  });
});
