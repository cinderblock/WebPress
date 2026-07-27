/**
 * Tests for the character checker. Run with `bun run test:unit`.
 *
 * Every banned character is built with String.fromCodePoint — writing them
 * literally would make this file fail its own check.
 */

import { describe, expect, test } from "bun:test";
import { findCharProblems, fixText } from "./check-chars";

const ch = (code: number) => String.fromCodePoint(code);

const RIGHT_SINGLE = ch(0x2019);
const LEFT_DOUBLE = ch(0x201c);
const RIGHT_DOUBLE = ch(0x201d);
const NBSP = ch(0x00a0);
const ZERO_WIDTH = ch(0x200b);
const BIDI_OVERRIDE = ch(0x202e);
const EM_DASH = ch(0x2014);
const ELLIPSIS = ch(0x2026);

const rules = (text: string) =>
  findCharProblems([{ path: "f.ts", text }]).map((p) => p.rule);

describe("findCharProblems", () => {
  test("accepts ordinary ASCII and the house typography", () => {
    // Em dashes, ellipses, accented letters and emoji are all deliberate.
    const text = `const a = "it's fine"; // spaced ${EM_DASH} like this, and ${ELLIPSIS} this\nconst caf = "café 🧩";`;
    expect(findCharProblems([{ path: "f.ts", text }])).toEqual([]);
  });

  test("flags curly quotes and primes", () => {
    expect(rules(`const s = ${RIGHT_SINGLE};`)).toEqual(["smart-quote"]);
    expect(rules(`${LEFT_DOUBLE}quoted${RIGHT_DOUBLE}`)).toEqual([
      "smart-quote",
      "smart-quote",
    ]);
    expect(rules(`5${ch(0x2032)} tall`)).toEqual(["smart-quote"]);
  });

  test("flags invisible characters", () => {
    expect(rules(`a${NBSP}b`)).toEqual(["invisible-character"]);
    expect(rules(`a${ZERO_WIDTH}b`)).toEqual(["invisible-character"]);
    expect(rules(ch(0xfeff) + "x")).toEqual(["invisible-character"]);
  });

  test("flags bidirectional controls (Trojan Source)", () => {
    expect(rules(`const x = "${BIDI_OVERRIDE}admin";`)).toEqual([
      "bidi-control",
    ]);
  });

  test("reports an accurate line and column", () => {
    const text = `line one\nokay ${RIGHT_SINGLE} here`;
    const [problem] = findCharProblems([{ path: "f.ts", text }]);
    expect(problem!.line).toBe(2);
    expect(problem!.column).toBe(6);
  });

  test("reports every occurrence, not just the first", () => {
    expect(rules(`${RIGHT_SINGLE}a${RIGHT_SINGLE}b${NBSP}`)).toEqual([
      "smart-quote",
      "smart-quote",
      "invisible-character",
    ]);
  });
});

describe("fixText", () => {
  test("maps curly quotes to their ASCII equivalents", () => {
    expect(fixText(`${LEFT_DOUBLE}hi${RIGHT_DOUBLE} it${RIGHT_SINGLE}s`)).toBe(
      `"hi" it's`,
    );
  });

  test("turns a non-breaking space into a normal one and deletes zero-widths", () => {
    expect(fixText(`a${NBSP}b${ZERO_WIDTH}c`)).toBe("a bc");
  });

  test("leaves house typography untouched", () => {
    const text = `keep ${EM_DASH} and ${ELLIPSIS} and café 🧩`;
    expect(fixText(text)).toBe(text);
  });

  test("is idempotent", () => {
    const once = fixText(`${LEFT_DOUBLE}x${RIGHT_DOUBLE}${NBSP}`);
    expect(fixText(once)).toBe(once);
  });

  test("output passes the checker", () => {
    const fixed = fixText(
      `${LEFT_DOUBLE}x${RIGHT_DOUBLE}${NBSP}${BIDI_OVERRIDE}`,
    );
    expect(findCharProblems([{ path: "f.ts", text: fixed }])).toEqual([]);
  });
});
