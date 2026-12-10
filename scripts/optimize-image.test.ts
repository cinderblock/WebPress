/**
 * Image optimization tests. Fixtures are generated with sharp rather than
 * committed, so the suite stays self-contained and needs no network.
 */

import { describe, expect, test } from "bun:test";
import { optimizeImage } from "./fetch-media";

const OPTS = { maxDimension: 2000, quality: 85 };
// Several full-size encodes in one test: Bun's 5 s default timed out on a
// machine busy with other jobs (100% CPU).
const ENCODE_TIMEOUT = 30_000;

async function make(
  width: number,
  height: number,
  format: "jpeg" | "png",
): Promise<Uint8Array> {
  const sharp = (await import("sharp")).default;
  // Noise, not flat colour: a solid image compresses so well that resizing
  // it proves nothing about real photos.
  const pixels = Buffer.alloc(width * height * 3);
  for (let i = 0; i < pixels.length; i++) pixels[i] = (i * 7919) % 256;
  const image = sharp(pixels, { raw: { width, height, channels: 3 } });
  return new Uint8Array(
    await (
      format === "png" ? image.png() : image.jpeg({ quality: 100 })
    ).toBuffer(),
  );
}

async function sizeOf(bytes: Uint8Array) {
  const sharp = (await import("sharp")).default;
  const meta = await sharp(bytes).metadata();
  return { width: meta.width, height: meta.height, format: meta.format };
}

describe("optimizeImage", () => {
  test("downscales an image past the dimension cap", async () => {
    const big = await make(3000, 1500, "jpeg");
    const out = await optimizeImage(big, "jpg", OPTS);
    const meta = await sizeOf(out);
    expect(meta.width).toBe(2000);
    expect(meta.height).toBe(1000); // aspect ratio preserved
    expect(out.byteLength).toBeLessThan(big.byteLength);
  });

  test("keeps the format, because content references the filename", async () => {
    const big = await make(2600, 2600, "png");
    const out = await optimizeImage(big, "png", OPTS);
    expect((await sizeOf(out)).format).toBe("png");
  });

  test("never enlarges a small image", async () => {
    const small = await make(300, 200, "jpeg");
    const out = await optimizeImage(small, "jpg", OPTS);
    const meta = await sizeOf(out);
    expect(meta.width).toBe(300);
    expect(meta.height).toBe(200);
  });

  test("leaves a small file byte-for-byte alone", async () => {
    const small = await make(300, 200, "jpeg");
    const out = await optimizeImage(small, "jpg", OPTS);
    expect(out).toBe(small);
  });

  test("passes non-raster files straight through", async () => {
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46]); // %PDF
    expect(await optimizeImage(pdf, "pdf", OPTS)).toBe(pdf);
    expect(await optimizeImage(pdf, "csv", OPTS)).toBe(pdf);
  });

  test(
    "never returns more bytes than it was given",
    async () => {
      for (const [w, h, f] of [
        [2400, 100, "jpeg"],
        [100, 2400, "png"],
        [2100, 2100, "jpeg"],
      ] as const) {
        const input = await make(w, h, f);
        const out = await optimizeImage(
          input,
          f === "png" ? "png" : "jpg",
          OPTS,
        );
        expect(out.byteLength).toBeLessThanOrEqual(input.byteLength);
      }
    },
    ENCODE_TIMEOUT,
  );

  test("honours a custom dimension cap", async () => {
    const big = await make(3000, 3000, "jpeg");
    const out = await optimizeImage(big, "jpg", { ...OPTS, maxDimension: 800 });
    expect((await sizeOf(out)).width).toBe(800);
  });
});
