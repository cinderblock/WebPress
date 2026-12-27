/** A real, empty D1 database for tests, set up by the migrations. */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { D1Database } from "@cloudflare/workers-types";
import { getPlatformProxy } from "wrangler";

const EDITOR = join(import.meta.dirname, "..");

export async function openTestDb() {
  const { env, dispose } = await getPlatformProxy<{ DB: D1Database }>({
    configPath: join(EDITOR, "wrangler.shared.example.jsonc"),
    persist: false,
  });
  const db = env.DB;
  /** Run statements the way `wrangler d1 execute` does: all of them or none. */
  const run = (sql: string[]) => db.batch(sql.map((s) => db.prepare(s)));

  const dir = join(EDITOR, "migrations");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql"));
  for (const file of files.sort())
    await run(
      readFileSync(join(dir, file), "utf8").split("--> statement-breakpoint"),
    );

  const clear = () =>
    run(["user", "site", "verification"].map((t) => `DELETE FROM ${t}`));
  return { db, run, clear, dispose };
}
