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
import { collectAssets, parseWxr, type Asset } from "./wxr";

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
  const consumed = new Set(
    [argv.indexOf("--out") + 1, argv.indexOf("--limit") + 1].filter(
      (i) => i > 0,
    ),
  );
  return {
    flags,
    outDir,
    limit: limitRaw ? Number(limitRaw) : undefined,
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

async function download(
  asset: Asset,
  root: string,
): Promise<"ok" | "skipped" | "failed"> {
  const dest = join(root, asset.path);
  if (await exists(dest)) return "skipped";

  const response = await fetch(asset.url, {
    headers: { "user-agent": "webpress-migration/1.0 (media fetch)" },
  });
  if (!response.ok) {
    console.error(`  ${response.status} ${asset.url}`);
    return "failed";
  }

  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, new Uint8Array(await response.arrayBuffer()));
  return "ok";
}

if (import.meta.main) {
  const { file, outDir, limit, flags } = parseMediaArgs(process.argv.slice(2));

  if (!file) {
    console.error(
      "fetch-media: no export file given.\n\n" +
        "  bun run scripts/fetch-media.ts <export.xml> [options]\n\n" +
        "Options:\n" +
        "  --out <dir>  write under <dir> instead of the repo root\n" +
        "  --limit N    only fetch the first N assets (for a smoke test)\n" +
        "  --dry-run    list what would be fetched\n",
    );
    process.exit(1);
  }

  const items = parseWxr(await Bun.file(file).text());
  const all = collectAssets(items);
  const assets = limit ? all.slice(0, limit) : all;

  console.log(
    `${all.length} assets in export${limit ? `, fetching ${assets.length}` : ""}`,
  );

  if (flags.has("--dry-run")) {
    for (const a of assets.slice(0, 20)) console.log(`  ${a.path}`);
    if (assets.length > 20) console.log(`  ... and ${assets.length - 20} more`);
    process.exit(0);
  }

  const root = outDir ?? join(import.meta.dirname, "..");
  const tally = { ok: 0, skipped: 0, failed: 0 };
  const queue = [...assets];

  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        try {
          tally[await download(next, root)]++;
        } catch (error) {
          console.error(`  ${next.url}: ${(error as Error).message}`);
          tally.failed++;
        }
      }
    }),
  );

  console.log(
    `\nDownloaded ${tally.ok}, skipped ${tally.skipped} (already present), ` +
      `failed ${tally.failed}.`,
  );
  if (tally.failed > 0) process.exit(1);
}
