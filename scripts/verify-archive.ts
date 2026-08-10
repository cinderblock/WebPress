/**
 * Check that the media archive is actually complete.
 *
 * "We keep the originals" is only true if someone verifies it. The failure
 * this exists to catch is silent: a fetch interrupted halfway, a sync that
 * skipped a file, an archive directory someone cleaned up — none of which
 * announce themselves, and all of which are discovered years later when the
 * source WordPress is long gone and the original is genuinely unrecoverable.
 *
 *   bun run scripts/verify-archive.ts [--archive <dir>]
 */

import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { MEDIA } from "../webpress/media";

export interface ArchiveGap {
  path: string;
  reason: "missing" | "size-mismatch";
  detail: string;
}

export interface ManifestRecord {
  path: string;
  originalBytes: number;
  bytes: number;
}

/**
 * Compare the manifest against what is actually on disk. Pure, so the rules
 * are testable without building a fixture tree.
 *
 * `archived` maps archive-relative path -> size in bytes.
 */
export function findArchiveGaps(
  records: ManifestRecord[],
  archived: Map<string, number>,
): ArchiveGap[] {
  const gaps: ArchiveGap[] = [];

  for (const record of records) {
    const relative = record.path.replace(/^public\/media\//, "");
    const size = archived.get(relative);

    if (size === undefined) {
      gaps.push({
        path: relative,
        reason: "missing",
        detail: `no archived original (source was ${record.originalBytes} bytes)`,
      });
      continue;
    }

    if (size !== record.originalBytes) {
      gaps.push({
        path: relative,
        reason: "size-mismatch",
        detail: `archived ${size} bytes, manifest says ${record.originalBytes}`,
      });
    }
  }

  return gaps;
}

if (import.meta.main) {
  const root = join(import.meta.dirname, "..");
  const argv = process.argv.slice(2);
  const dirIndex = argv.indexOf("--archive");
  const archiveDir = join(
    root,
    dirIndex === -1
      ? MEDIA.archive.dir
      : (argv[dirIndex + 1] ?? MEDIA.archive.dir),
  );

  let manifest: { assets: ManifestRecord[] };
  try {
    manifest = JSON.parse(
      await readFile(join(root, "content/media-manifest.json"), "utf8"),
    );
  } catch {
    console.error(
      "verify-archive: no content/media-manifest.json — run fetch-media first.",
    );
    process.exit(2);
  }

  const archived = new Map<string, number>();
  for (const record of manifest.assets) {
    const relative = record.path.replace(/^public\/media\//, "");
    try {
      archived.set(relative, (await stat(join(archiveDir, relative))).size);
    } catch {
      // Absent; findArchiveGaps reports it.
    }
  }

  const gaps = findArchiveGaps(manifest.assets, archived);

  if (gaps.length === 0) {
    console.log(
      `verify-archive: all ${manifest.assets.length} originals present in ${archiveDir}`,
    );
    process.exit(0);
  }

  console.error(
    `verify-archive: ${gaps.length} of ${manifest.assets.length} originals ` +
      `are not safely archived:\n`,
  );
  for (const gap of gaps) {
    console.error(`  [${gap.reason}] ${gap.path}\n      ${gap.detail}`);
  }
  console.error(
    "\nRe-run fetch-media to repair. Do this BEFORE the source site is " +
      "retired — afterwards these files cannot be recovered.",
  );
  process.exit(1);
}
