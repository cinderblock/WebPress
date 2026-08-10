/**
 * Import a WordPress WXR export file into the content tree.
 *
 * This is the thin filesystem wrapper; all the work lives in wxr.ts, which is
 * pure and isomorphic so the browser wizard can reuse it unchanged.
 *
 * Get the file from WP Admin -> Tools -> Export -> All content -> Download.
 * No credentials, no REST API, no server access — and unlike the REST API's
 * `content.rendered`, a WXR export carries RAW post_content, so WordPress's
 * render-time typography never gets baked into your source.
 *
 *   bun run scripts/import-wxr.ts export.xml [--drafts] [--normalize] [--dry-run]
 *   bun run scripts/import-wxr.ts export.xml --out build/preview
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseSiteUrl, parseWxr, summarize, wxrToFiles } from "./wxr";

export interface ParsedArgs {
  file?: string;
  outDir?: string;
  flags: Set<string>;
}

/**
 * Exported and pure so it can be tested: the first version of this had an
 * off-by-one that swallowed the input file whenever `--out` was absent
 * (`indexOf` returns -1, so `-1 + 1 === 0` excluded argument zero).
 */
export function parseArgs(argv: string[]): ParsedArgs {
  const flags = new Set(argv.filter((a) => a.startsWith("--")));

  // --out <dir> writes somewhere other than the repo root, so an import can
  // be inspected before it replaces real content.
  const outIndex = argv.indexOf("--out");
  const outValueIndex = outIndex === -1 ? -1 : outIndex + 1;

  return {
    flags,
    outDir: outIndex === -1 ? undefined : argv[outValueIndex],
    file: argv.find((a, i) => !a.startsWith("--") && i !== outValueIndex),
  };
}

// ---- CLI --------------------------------------------------------------------
// Guarded so importing parseArgs (from tests, or the future wizard) doesn't
// execute the command.
if (import.meta.main) {
  const { file, outDir, flags } = parseArgs(process.argv.slice(2));

  if (!file) {
    console.error(
      "import-wxr: no export file given.\n\n" +
        "  bun run scripts/import-wxr.ts <export.xml> [options]\n\n" +
        "Options:\n" +
        "  --drafts     include drafts, pending, and private items\n" +
        "  --normalize  strip smart quotes the author pasted in\n" +
        "  --dry-run    report what would be written, write nothing\n" +
        "  --out <dir>  write under <dir> instead of the repo root\n\n" +
        "Export one from WP Admin -> Tools -> Export -> All content.",
    );
    process.exit(1);
  }

  const xml = await readFile(file, "utf8");
  const items = parseWxr(xml);

  if (items.length === 0) {
    console.error(
      `import-wxr: no items found in ${file}.\n` +
        "Is this a WordPress eXtended RSS export (Tools -> Export)?",
    );
    process.exit(2);
  }

  console.log(`Parsed ${items.length} items from ${file}:`);
  for (const [type, count] of Object.entries(summarize(items)).sort()) {
    console.log(`  ${String(count).padStart(5)}  ${type}`);
  }

  const files = wxrToFiles(items, {
    includeUnpublished: flags.has("--drafts"),
    normalize: flags.has("--normalize"),
    siteUrl: parseSiteUrl(xml),
  });

  const root = outDir ?? join(import.meta.dirname, "..");

  if (flags.has("--dry-run")) {
    console.log(`\nWould write ${files.length} files:`);
    for (const f of files.slice(0, 20)) console.log(`  ${f.path}`);
    if (files.length > 20) console.log(`  ... and ${files.length - 20} more`);
    process.exit(0);
  }

  for (const f of files) {
    const dest = join(root, f.path);
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, f.content);
  }

  console.log(`\nWrote ${files.length} content files under ${root}.`);
  console.log(
    outDir
      ? "Inspect them, then re-run without --out to import for real."
      : "Next: bun run build:content && bun run dev",
  );
}
