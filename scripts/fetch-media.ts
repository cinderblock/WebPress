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
import {
  collectAssets,
  collectReferencedAssets,
  parseSiteUrl,
  parseWxr,
  wxrToFiles,
  type Asset,
} from "./wxr";

/** Workers Static Assets rejects anything larger. Verified in CF docs. */
const MAX_ASSET_BYTES = 25 * 1024 * 1024;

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
  const consumed = new Set(
    [
      argv.indexOf("--out") + 1,
      argv.indexOf("--limit") + 1,
      argv.indexOf("--max-mib") + 1,
    ].filter((i) => i > 0),
  );
  return {
    flags,
    outDir,
    limit: limitRaw ? Number(limitRaw) : undefined,
    maxMib: maxRaw ? Number(maxRaw) : undefined,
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

type Outcome = "ok" | "skipped" | "failed" | "too-big";

async function download(
  asset: Asset,
  root: string,
  maxBytes: number,
): Promise<Outcome> {
  const dest = join(root, asset.path);
  if (await exists(dest)) return "skipped";

  const response = await fetch(asset.url, {
    headers: { "user-agent": "webpress-migration/1.0 (media fetch)" },
  });
  if (!response.ok) {
    console.error(`  ${response.status} ${asset.url}`);
    return "failed";
  }

  // Check the declared size before reading the body, so an oversized file
  // costs nothing to reject.
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > maxBytes) {
    await response.body?.cancel();
    console.error(
      `  too big (${mib(declared)}): ${asset.path}` +
        (asset.referencedBy?.length
          ? `\n      referenced by ${asset.referencedBy.join(", ")}`
          : ""),
    );
    return "too-big";
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > maxBytes) {
    console.error(`  too big (${mib(bytes.byteLength)}): ${asset.path}`);
    return "too-big";
  }

  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, bytes);
  return "ok";
}

if (import.meta.main) {
  const { file, outDir, limit, maxMib, flags } = parseMediaArgs(
    process.argv.slice(2),
  );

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
        wxrToFiles(items, { includeUnpublished: flags.has("--drafts") }),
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
  const tally = { ok: 0, skipped: 0, failed: 0, "too-big": 0 };
  const queue = [...assets];

  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        try {
          tally[await download(next, root, maxBytes)]++;
        } catch (error) {
          console.error(`  ${next.url}: ${(error as Error).message}`);
          tally.failed++;
        }
      }
    }),
  );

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
