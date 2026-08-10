/**
 * Download the media library referenced by a WordPress export.
 *
 * Content import rewrites every `wp-content/uploads` URL to a local
 * `/media/...` path (see wxr.ts). This fetches the actual files so the site
 * stops hot-linking WordPress — otherwise every image dies the day the old
 * site is switched off, which is the whole point of migrating.
 *
 * Kept separate from the import because it is the only part that needs the
 * network: parsing and conversion stay pure so the browser wizard can reuse
 * them.
 *
 *   bun run scripts/fetch-media.ts export.xml [--out <dir>] [--limit N] [--dry-run]
 */

import { mkdir, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { MEDIA } from "../webpress/media";
import {
  collectAssets,
  collectReferencedAssets,
  parseSiteUrl,
  parseWxr,
  wxrToFiles,
  type Asset,
} from "./wxr";

/**
 * Defaults come from the site media policy (content/config/media.json) so the
 * migration and the editor resize to the same size. CLI flags still override
 * for one-off runs.
 */
const MAX_ASSET_BYTES = MEDIA.maxMib * 1024 * 1024;

/** Polite: a migration should not hammer someone's server. */
const CONCURRENCY = 6;

export function parseMediaArgs(argv: string[]) {
  const flags = new Set(argv.filter((a) => a.startsWith("--")));
  const valueOf = (name: string) => {
    const i = argv.indexOf(name);
    return i === -1 ? undefined : argv[i + 1];
  };
  const outDir = valueOf("--out");
  const limitRaw = valueOf("--limit");
  const maxRaw = valueOf("--max-mib");
  const dimRaw = valueOf("--max-dimension");
  const qualityRaw = valueOf("--quality");
  const archiveRaw = valueOf("--archive");
  const consumed = new Set(
    [
      argv.indexOf("--out") + 1,
      argv.indexOf("--limit") + 1,
      argv.indexOf("--max-mib") + 1,
      argv.indexOf("--max-dimension") + 1,
      argv.indexOf("--quality") + 1,
      argv.indexOf("--archive") + 1,
    ].filter((i) => i > 0),
  );
  return {
    flags,
    outDir,
    limit: limitRaw ? Number(limitRaw) : undefined,
    maxMib: maxRaw ? Number(maxRaw) : undefined,
    maxDimension: dimRaw ? Number(dimRaw) : undefined,
    quality: qualityRaw ? Number(qualityRaw) : undefined,
    archive: archiveRaw,
    file: argv.find((a, i) => !a.startsWith("--") && !consumed.has(i)),
  };
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

const mib = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MiB`;
const kb = (bytes: number) => `${(bytes / 1024).toFixed(0)} KB`;

/** Formats worth resizing. Anything else (PDF, CSV) passes through. */
const RASTER = new Set(["jpg", "jpeg", "png", "webp"]);

/** Re-encode anything at least this large, even if within the dimension cap. */
const OPTIMIZE_OVER_BYTES = 1048576;

export interface OptimizeOptions {
  /** Longest edge, in pixels. */
  maxDimension: number;
  /** JPEG/WebP quality. */
  quality: number;
}

/**
 * Downscale oversized uploads to something a website should actually serve.
 *
 * WordPress media libraries are full of camera and scanner originals — this
 * export contained a 10625x13750 flyer scan at 27.7 MiB, which is both
 * undeployable (over the 25 MiB Workers limit) and absurd to send to a
 * phone. At 2000px it is 413 KB and still perfectly readable.
 *
 * The format is always preserved: content references the exact filename, so
 * turning a .png into .webp would break every link to it. Returns the
 * original bytes if the result is not actually smaller.
 */
export async function optimizeImage(
  bytes: Uint8Array,
  extension: string,
  options: OptimizeOptions,
): Promise<Uint8Array> {
  if (!RASTER.has(extension.toLowerCase())) return bytes;

  const sharp = (await import("sharp")).default;
  const image = sharp(bytes, { animated: true });
  const meta = await image.metadata();
  const longest = Math.max(meta.width ?? 0, meta.height ?? 0);

  const oversized = longest > options.maxDimension;
  const heavy = bytes.byteLength > OPTIMIZE_OVER_BYTES;
  if (!oversized && !heavy) return bytes;

  // .rotate() with no argument applies EXIF orientation, which must happen
  // before resizing or a portrait photo gets the landscape box.
  let pipeline = image.rotate().resize({
    width: options.maxDimension,
    height: options.maxDimension,
    fit: "inside",
    withoutEnlargement: true,
  });

  pipeline =
    extension.toLowerCase() === "png"
      ? pipeline.png({ compressionLevel: 9, palette: true })
      : extension.toLowerCase() === "webp"
        ? pipeline.webp({ quality: options.quality })
        : pipeline.jpeg({ quality: options.quality, mozjpeg: true });

  const out = new Uint8Array(await pipeline.toBuffer());

  // Never make a file bigger by "optimizing" it.
  return out.byteLength < bytes.byteLength ? out : bytes;
}

type Outcome = "ok" | "skipped" | "failed" | "too-big";

/**
 * What the import did to one file. Recorded so the reduction is a DEFINED,
 * REPEATABLE step rather than a one-off act.
 */
export interface MediaRecord {
  path: string;
  url: string;
  bytes: number;
  originalBytes: number;
  width?: number;
  height?: number;
  originalWidth?: number;
  originalHeight?: number;
  optimized: boolean;
}

async function dimensionsOf(bytes: Uint8Array, extension: string) {
  if (!RASTER.has(extension.toLowerCase())) return {};
  try {
    const sharp = (await import("sharp")).default;
    const meta = await sharp(bytes).metadata();
    return { width: meta.width, height: meta.height };
  } catch {
    return {};
  }
}

/**
 * Keep the untouched original somewhere outside the repo.
 *
 * Downscaling is irreversible once the source WordPress is switched off, and
 * that is precisely when someone will want the full-resolution copy back.
 * The archive is a plain directory tree so any sync tool can push it to
 * whatever the organisation already uses (see README: rclone handles Google
 * Drive, Dropbox, S3, R2, Box).
 */
async function archiveOriginal(
  asset: Asset,
  bytes: Uint8Array,
  archiveDir: string,
): Promise<void> {
  // public/media/2025/07/x.jpg -> <archive>/2025/07/x.jpg
  const relative = asset.path.replace(/^public\/media\//, "");
  const dest = join(archiveDir, relative);

  // Compare SIZE, not mere existence. A half-written file from an
  // interrupted run exists but is not an archive of anything, and skipping
  // on existence alone made that damage permanent — the repair run would
  // walk straight past it. verify-archive reports exactly this case.
  try {
    if ((await stat(dest)).size === bytes.byteLength) return;
  } catch {
    // Not there yet; write it.
  }

  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, bytes);
}

async function download(
  asset: Asset,
  root: string,
  maxBytes: number,
  optimize: OptimizeOptions | undefined,
  force: boolean,
  records: MediaRecord[],
  archiveDir: string | undefined,
): Promise<Outcome> {
  const dest = join(root, asset.path);
  if (!force && (await exists(dest))) return "skipped";

  const response = await fetch(asset.url, {
    headers: { "user-agent": "webpress-migration/1.0 (media fetch)" },
  });
  if (!response.ok) {
    console.error(`  ${response.status} ${asset.url}`);
    return "failed";
  }

  const original = new Uint8Array(await response.arrayBuffer());
  const extension = asset.path.split(".").pop() ?? "";

  // Archive BEFORE optimizing: this is the only copy of the original that
  // will exist once the source site goes away.
  if (archiveDir) await archiveOriginal(asset, original, archiveDir);

  let bytes: Uint8Array<ArrayBufferLike> = original;
  if (optimize) {
    try {
      bytes = await optimizeImage(original, extension, optimize);
      if (bytes.byteLength < original.byteLength) {
        console.log(
          `  optimized ${asset.path.replace("public/media/", "")}: ` +
            `${mib(original.byteLength)} -> ${kb(bytes.byteLength)}`,
        );
      }
    } catch (error) {
      // A corrupt or exotic image should not fail the whole migration.
      console.error(
        `  could not optimize ${asset.path}: ${(error as Error).message}`,
      );
    }
  }

  if (bytes.byteLength > maxBytes) {
    console.error(
      `  too big (${mib(bytes.byteLength)}): ${asset.path}` +
        (asset.referencedBy?.length
          ? `\n      referenced by ${asset.referencedBy.join(", ")}`
          : ""),
    );
    return "too-big";
  }

  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, bytes);

  const before = await dimensionsOf(original, extension);
  const after =
    bytes === original ? before : await dimensionsOf(bytes, extension);
  records.push({
    path: asset.path,
    url: asset.url,
    bytes: bytes.byteLength,
    originalBytes: original.byteLength,
    width: after.width,
    height: after.height,
    originalWidth: before.width,
    originalHeight: before.height,
    optimized: bytes !== original,
  });
  return "ok";
}

if (import.meta.main) {
  const { file, outDir, limit, maxMib, maxDimension, quality, archive, flags } =
    parseMediaArgs(process.argv.slice(2));

  if (!file) {
    console.error(
      "fetch-media: no export file given.\n\n" +
        "  bun run scripts/fetch-media.ts <export.xml> [options]\n\n" +
        "Options:\n" +
        "  --all        fetch the whole media library, not just what is used\n" +
        "  --drafts     also count media referenced by unpublished content\n" +
        "  --out <dir>  write under <dir> instead of the repo root\n" +
        "  --limit N    only fetch the first N assets (for a smoke test)\n" +
        "  --max-mib N  skip files larger than N MiB (default 25, the\n" +
        "               Workers Static Assets limit)\n" +
        "  --max-dimension N  downscale images over N px on the long edge\n" +
        "                     (default 2000)\n" +
        "  --quality N        JPEG/WebP quality when re-encoding (default 85)\n" +
        "  --no-optimize      keep originals byte-for-byte\n" +
        "  --dry-run    list what would be fetched\n",
    );
    process.exit(1);
  }

  const xml = await Bun.file(file).text();
  const items = parseWxr(xml);

  // Default to what the content actually references. A WordPress media
  // library accumulates years of unused uploads, and — more importantly —
  // content points at RESIZED variants that `wp:attachment_url` never lists,
  // so the library is simultaneously too much and not enough.
  const all = flags.has("--all")
    ? collectAssets(items)
    : collectReferencedAssets(
        wxrToFiles(items, {
          includeUnpublished: flags.has("--drafts"),
          siteUrl: parseSiteUrl(xml),
        }),
        parseSiteUrl(xml),
      );

  const assets = limit ? all.slice(0, limit) : all;

  console.log(
    `${all.length} ${flags.has("--all") ? "library" : "referenced"} assets` +
      `${limit ? `, fetching ${assets.length}` : ""}`,
  );

  if (flags.has("--dry-run")) {
    for (const a of assets.slice(0, 20)) console.log(`  ${a.path}`);
    if (assets.length > 20) console.log(`  ... and ${assets.length - 20} more`);
    process.exit(0);
  }

  const root = outDir ?? join(import.meta.dirname, "..");
  const maxBytes = maxMib ? maxMib * 1048576 : MAX_ASSET_BYTES;
  // Keeping originals is the DEFAULT: the source disappears when WordPress
  // is retired, and that is exactly when someone wants them back.
  const archiveDir =
    flags.has("--no-archive") || !MEDIA.archive.keepOriginals
      ? undefined
      : join(root, archive ?? MEDIA.archive.dir);
  const optimize = flags.has("--no-optimize")
    ? undefined
    : {
        maxDimension: maxDimension ?? MEDIA.maxDimension,
        quality: quality ?? MEDIA.quality,
      };
  const tally = { ok: 0, skipped: 0, failed: 0, "too-big": 0 };
  const records: MediaRecord[] = [];
  const queue = [...assets];

  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        try {
          tally[
            await download(
              next,
              root,
              maxBytes,
              optimize,
              flags.has("--force"),
              records,
              archiveDir,
            )
          ]++;
        } catch (error) {
          console.error(`  ${next.url}: ${(error as Error).message}`);
          tally.failed++;
        }
      }
    }),
  );

  if (records.length > 0) {
    records.sort((a, b) => a.path.localeCompare(b.path));
    const manifest = {
      note:
        "Generated by scripts/fetch-media.ts. Records what the import did to " +
        "each file, so the reduction is a repeatable step rather than a " +
        "one-off: raise maxDimension and re-run with --force to pull " +
        "higher-resolution copies. That only works while the source site is " +
        "still online, so archive the originals before retiring it.",
      archive: archiveDir ? (archive ?? "media-originals") : null,
      settings: {
        maxMib: maxBytes / 1048576,
        ...(optimize ?? { optimize: false }),
      },
      totalBytes: records.reduce((sum, r) => sum + r.bytes, 0),
      originalBytes: records.reduce((sum, r) => sum + r.originalBytes, 0),
      assets: records,
    };
    const manifestPath = join(root, "content/media-manifest.json");
    await mkdir(dirname(manifestPath), { recursive: true });
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
    console.log(`\nManifest written: content/media-manifest.json`);
  }

  console.log(
    `\nDownloaded ${tally.ok}, skipped ${tally.skipped} (already present), ` +
      `too big ${tally["too-big"]}, failed ${tally.failed}.`,
  );
  if (tally["too-big"] > 0) {
    console.log(
      `\nFiles over ${mib(maxBytes)} were left behind — Workers Static Assets ` +
        `will not serve them.\nRe-export them at web resolution, or remove the ` +
        `reference from the content named above.`,
    );
  }
  if (tally.failed > 0) process.exit(1);
}
