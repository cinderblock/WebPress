/**
 * Push archived originals to R2.
 *
 * The local `media-originals/` directory is a staging area, not a backup —
 * it lives on one machine and is gitignored. This copies it to durable
 * object storage, driven by the manifest so it uploads exactly what the
 * import recorded rather than whatever happens to be lying around.
 *
 * Uses `wrangler r2 object put` rather than the S3 API deliberately: wrangler
 * is already authenticated, so no API token has to be minted, stored, or
 * later revoked. It costs a process per file, which is why uploads run
 * concurrently.
 *
 *   bun run scripts/push-r2.ts --bucket <name> --account <id> [options]
 *
 * R2 must be enabled on the account first (a one-time click-through in the
 * Cloudflare dashboard); otherwise every call fails with code 10042.
 */

import { readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { MEDIA } from "../webpress/media";

interface Args {
  bucket?: string;
  account?: string;
  archive: string;
  manifest: string;
  prefix: string;
  concurrency: number;
  dryRun: boolean;
}

export function parsePushArgs(argv: string[]): Args {
  const valueOf = (name: string) => {
    const i = argv.indexOf(name);
    return i === -1 ? undefined : argv[i + 1];
  };
  return {
    bucket: valueOf("--bucket"),
    account: valueOf("--account"),
    archive: valueOf("--archive") ?? MEDIA.archive.dir,
    manifest: valueOf("--manifest") ?? "content/media-manifest.json",
    // Namespacing by "originals/" leaves room for derivatives in the same
    // bucket later without a migration.
    prefix: valueOf("--prefix") ?? "originals/",
    concurrency: Number(valueOf("--concurrency") ?? 4),
    dryRun: argv.includes("--dry-run"),
  };
}

/** Archive-relative path for a manifest entry. */
export function archiveKey(manifestPath: string): string {
  return manifestPath.replace(/^public\/media\//, "");
}

if (import.meta.main) {
  const args = parsePushArgs(process.argv.slice(2));
  const root = process.cwd();

  if (!args.bucket) {
    console.error(
      "push-r2: --bucket is required.\n\n" +
        "  bun run scripts/push-r2.ts --bucket <name> [--account <id>]\n\n" +
        "Options:\n" +
        "  --archive <dir>    originals directory (default from media.json)\n" +
        "  --manifest <path>  manifest to drive the upload\n" +
        "  --prefix <path>    key prefix in the bucket (default originals/)\n" +
        "  --concurrency N    parallel uploads (default 4)\n" +
        "  --dry-run          list what would be uploaded\n",
    );
    process.exit(1);
  }

  let manifest: { assets: { path: string; originalBytes: number }[] };
  try {
    manifest = JSON.parse(await readFile(join(root, args.manifest), "utf8"));
  } catch {
    console.error(
      `push-r2: cannot read ${args.manifest}. Run fetch-media first.`,
    );
    process.exit(2);
  }

  const archiveDir = resolve(root, args.archive);
  const uploads: { key: string; file: string; bytes: number }[] = [];
  const missing: string[] = [];

  for (const asset of manifest.assets) {
    const rel = archiveKey(asset.path);
    const file = join(archiveDir, rel);
    try {
      const size = (await stat(file)).size;
      // Same guard as verify-archive: a truncated file exists but archives
      // nothing, and uploading it would make the damage durable.
      if (size !== asset.originalBytes) {
        missing.push(`${rel} (size ${size}, expected ${asset.originalBytes})`);
        continue;
      }
      uploads.push({ key: `${args.prefix}${rel}`, file, bytes: size });
    } catch {
      missing.push(`${rel} (absent)`);
    }
  }

  if (missing.length > 0) {
    console.error(
      `push-r2: ${missing.length} originals are missing or damaged locally; ` +
        `refusing to upload a partial archive.\n`,
    );
    for (const m of missing.slice(0, 10)) console.error(`  ${m}`);
    console.error("\nRun fetch-media to repair, then verify:archive.");
    process.exit(1);
  }

  const total = uploads.reduce((sum, u) => sum + u.bytes, 0);
  console.log(
    `${uploads.length} originals, ${(total / 1048576).toFixed(1)} MiB ` +
      `-> r2://${args.bucket}/${args.prefix}`,
  );

  if (args.dryRun) {
    for (const u of uploads.slice(0, 15)) console.log(`  ${u.key}`);
    if (uploads.length > 15)
      console.log(`  ... and ${uploads.length - 15} more`);
    process.exit(0);
  }

  const env = { ...process.env };
  if (args.account) env.CLOUDFLARE_ACCOUNT_ID = args.account;

  const queue = [...uploads];
  let done = 0;
  let failed = 0;

  await Promise.all(
    Array.from({ length: Math.max(1, args.concurrency) }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const proc = Bun.spawn(
          [
            "bunx",
            "wrangler",
            "r2",
            "object",
            "put",
            `${args.bucket}/${next.key}`,
            "--file",
            next.file,
            "--remote",
          ],
          { env, stdout: "pipe", stderr: "pipe" },
        );
        const code = await proc.exited;
        if (code === 0) {
          done++;
          console.log(`  ok ${next.key}`);
        } else {
          failed++;
          console.error(`  FAILED ${next.key}`);
          console.error(
            (await new Response(proc.stderr).text())
              .split("\n")
              .slice(-6)
              .join("\n"),
          );
        }
      }
    }),
  );

  console.log(`\nUploaded ${done}, failed ${failed}.`);
  if (failed > 0) process.exit(1);
}
