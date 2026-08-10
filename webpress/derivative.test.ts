import { describe, expect, test } from "bun:test";
import {
  derivativeKey,
  derivativeName,
  hashBytes,
  isDerivativeName,
  type DerivativeParams,
} from "./derivative";

const PARAMS: DerivativeParams = {
  maxDimension: 2000,
  quality: 85,
  format: "webp",
  encoder: "sharp@0.35.3",
};

const SRC = "abc123";

describe("hashBytes", () => {
  test("is stable for the same bytes", async () => {
    const a = await hashBytes(new Uint8Array([1, 2, 3]));
    const b = await hashBytes(new Uint8Array([1, 2, 3]));
    expect(a).toBe(b);
  });

  test("differs for different bytes", async () => {
    expect(await hashBytes(new Uint8Array([1]))).not.toBe(
      await hashBytes(new Uint8Array([2])),
    );
  });
});

describe("derivativeKey", () => {
  test("same inputs give the same key — this is the cache hit", async () => {
    expect(await derivativeKey(SRC, PARAMS)).toBe(
      await derivativeKey(SRC, PARAMS),
    );
  });

  test("changing ANY parameter changes the key", async () => {
    const base = await derivativeKey(SRC, PARAMS);
    expect(await derivativeKey("different", PARAMS)).not.toBe(base);
    expect(
      await derivativeKey(SRC, { ...PARAMS, maxDimension: 1500 }),
    ).not.toBe(base);
    expect(await derivativeKey(SRC, { ...PARAMS, quality: 80 })).not.toBe(base);
    expect(await derivativeKey(SRC, { ...PARAMS, format: "jpg" })).not.toBe(
      base,
    );
    // An encoder upgrade can change output bytes, so it must bust the cache.
    expect(
      await derivativeKey(SRC, { ...PARAMS, encoder: "sharp@0.36.0" }),
    ).not.toBe(base);
  });

  test("reverting a setting restores the old key, so old files are hits", async () => {
    const original = await derivativeKey(SRC, PARAMS);
    const changed = await derivativeKey(SRC, { ...PARAMS, quality: 70 });
    const reverted = await derivativeKey(SRC, { ...PARAMS, quality: 85 });
    expect(changed).not.toBe(original);
    expect(reverted).toBe(original);
  });

  test("is short and hex", async () => {
    expect(await derivativeKey(SRC, PARAMS)).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe("derivativeName", () => {
  test("keeps the directory and a readable stem", () => {
    expect(derivativeName("2025/07/flyer.jpg", "a1b2c3d4", "webp")).toBe(
      "2025/07/flyer.a1b2c3d4.webp",
    );
  });

  test("handles a file at the root", () => {
    expect(derivativeName("logo.png", "0badc0de", "webp")).toBe(
      "logo.0badc0de.webp",
    );
  });

  test("replaces an existing key instead of stacking them", () => {
    // Re-deriving must not produce flyer.aaaaaaaa.bbbbbbbb.webp
    const once = derivativeName("2025/07/flyer.jpg", "aaaaaaaa", "webp");
    const twice = derivativeName(once, "bbbbbbbb", "webp");
    expect(twice).toBe("2025/07/flyer.bbbbbbbb.webp");
  });

  test("survives dots in the stem", () => {
    expect(derivativeName("a/8.5-x-11_Color.jpg", "12345678", "webp")).toBe(
      "a/8.5-x-11_Color.12345678.webp",
    );
  });
});

describe("isDerivativeName", () => {
  test("recognises derived names", () => {
    expect(isDerivativeName("2025/07/flyer.a1b2c3d4.webp")).toBe(true);
  });

  test("rejects plain ones", () => {
    expect(isDerivativeName("2025/07/flyer.jpg")).toBe(false);
    expect(isDerivativeName("2025/07/flyer.notahash.webp")).toBe(false);
  });
});
