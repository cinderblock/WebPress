/**
 * The shared media policy, and — more importantly — proof that the resizer
 * actually obeys it.
 *
 * There will be two resizers (sharp in the migration CLI, canvas in the
 * browser editor) because sharp cannot run in a Cloudflare Worker. The whole
 * reason the policy is data is so they cannot drift apart, and the test that
 * matters is the one asserting sharp's real output matches what targetSize()
 * predicts. The browser implementation must be held to the same test.
 */

import { describe, expect, test } from "bun:test";
import { needsResize, targetSize, type MediaPolicy } from "webpress/media";
import { optimizeImage } from "./fetch-media";
import { MEDIA } from "./media-policy";

const POLICY: MediaPolicy = {
  maxDimension: 2000,
  quality: 85,
  maxMib: 25,
  archive: { keepOriginals: true, dir: "media-originals" },
};

describe("media policy", () => {
  test("ships a sane default policy", () => {
    expect(MEDIA.maxDimension).toBeGreaterThan(0);
    expect(MEDIA.quality).toBeGreaterThan(0);
    expect(MEDIA.quality).toBeLessThanOrEqual(100);
    // Anything above this cannot be served by Workers Static Assets at all.
    expect(MEDIA.maxMib).toBeLessThanOrEqual(25);
    expect(MEDIA.archive.keepOriginals).toBe(true);
  });
});

describe("needsResize", () => {
  test("flags images past the dimension cap on either edge", () => {
    expect(needsResize(3000, 100, 1000, POLICY)).toBe(true);
    expect(needsResize(100, 3000, 1000, POLICY)).toBe(true);
  });

  test("flags heavy files even when the dimensions are fine", () => {
    expect(needsResize(800, 600, 5 * 1048576, POLICY)).toBe(true);
  });

  test("leaves small, light images alone", () => {
    expect(needsResize(800, 600, 50_000, POLICY)).toBe(false);
    // Exactly at the cap is not over it.
    expect(needsResize(2000, 2000, 50_000, POLICY)).toBe(false);
  });
});

describe("targetSize", () => {
  test("preserves aspect ratio", () => {
    expect(targetSize(4000, 2000, POLICY)).toEqual({
      width: 2000,
      height: 1000,
    });
    expect(targetSize(2000, 4000, POLICY)).toEqual({
      width: 1000,
      height: 2000,
    });
  });

  test("never enlarges", () => {
    expect(targetSize(300, 200, POLICY)).toEqual({ width: 300, height: 200 });
  });

  test("handles the real flyer's extreme ratio", () => {
    // 10625x13750 was a genuine upload; it must land inside the box.
    const out = targetSize(10625, 13750, POLICY);
    expect(Math.max(out.width, out.height)).toBe(2000);
    expect(out.width).toBeLessThanOrEqual(2000);
  });
});

describe("the resizer obeys the policy", () => {
  async function jpegOf(width: number, height: number) {
    const sharp = (await import("sharp")).default;
    const pixels = Buffer.alloc(width * height * 3);
    for (let i = 0; i < pixels.length; i++) pixels[i] = (i * 7919) % 256;
    return new Uint8Array(
      await sharp(pixels, { raw: { width, height, channels: 3 } })
        .jpeg({ quality: 100 })
        .toBuffer(),
    );
  }

  async function sizeOf(bytes: Uint8Array) {
    const sharp = (await import("sharp")).default;
    const meta = await sharp(bytes).metadata();
    return { width: meta.width!, height: meta.height! };
  }

  test.each([
    [3000, 1500],
    [1500, 3000],
    [2400, 2400],
  ])("sharp output matches targetSize for %ix%i", async (w, h) => {
    const input = await jpegOf(w, h);
    const out = await optimizeImage(input, "jpg", {
      maxDimension: POLICY.maxDimension,
      quality: POLICY.quality,
    });
    expect(await sizeOf(out)).toEqual(targetSize(w, h, POLICY));
  });

  test("an image the policy says to leave alone is returned untouched", async () => {
    const input = await jpegOf(400, 300);
    expect(needsResize(400, 300, input.byteLength, POLICY)).toBe(false);
    const out = await optimizeImage(input, "jpg", {
      maxDimension: POLICY.maxDimension,
      quality: POLICY.quality,
    });
    expect(out).toBe(input);
  });
});
