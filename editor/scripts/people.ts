/**
 * Who can use a shared editor, and which sites it has.
 *
 *   bun run people list
 *   bun run people site <id> --repo <owner/name> --installation <number>
 *       --origin <https://…> --worker <name> --workers-host <account>.workers.dev
 *       [--branch master] [--publish live|review]
 *   bun run people invite <email> [--name <name>] [--site <id>]… [--forget-devices]
 *   bun run people remove <email> [--site <id>]
 *
 * `invite` prints a link that makes one passkey. It's for someone new, and for
 * someone who has lost their devices or wants to add one.
 *
 * Each takes `--local`, for the database `wrangler dev` uses, and `--config`, for
 * a config other than wrangler.shared.jsonc.
 */

import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  INVITE_DAYS,
  inviteSql,
  PEOPLE_SQL,
  removeSql,
  siteSql,
  SITES_SQL,
} from "../src/db/people";
import { hashToken } from "../src/signin/invite";

const EDITOR = resolve(import.meta.dirname, "..");

const { positionals, values: options } = parseArgs({
  allowPositionals: true,
  options: {
    config: { type: "string" },
    local: { type: "boolean", default: false },
    name: { type: "string" },
    site: { type: "string", multiple: true, default: [] },
    "forget-devices": { type: "boolean", default: false },
    repo: { type: "string" },
    installation: { type: "string" },
    origin: { type: "string" },
    worker: { type: "string" },
    "workers-host": { type: "string" },
    branch: { type: "string", default: "master" },
    publish: { type: "string", default: "live" },
  },
});
const [command, subject] = positionals;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function need(name: keyof typeof options): string {
  const value = options[name];
  if (typeof value !== "string" || !value) fail(`It needs --${name}.`);
  return value;
}

const configPath = options.config
  ? resolve(options.config)
  : resolve(EDITOR, "wrangler.shared.jsonc");

async function editorUrl(): Promise<string> {
  const config = Bun.JSONC.parse(await Bun.file(configPath).text()) as {
    vars?: { EDITOR_URL?: string };
  };
  const url = config.vars?.EDITOR_URL;
  if (!url) fail(`${configPath} doesn't set EDITOR_URL.`);
  return new URL(url).origin;
}

/** Run some SQL, all of it or none, and return what each statement found. */
function run(sql: string[]): Record<string, unknown>[][] {
  const { status, stdout, stderr } = spawnSync(
    "bunx",
    [
      ...["wrangler", "d1", "execute", "DB", "--json", "--yes"],
      ...[options.local ? "--local" : "--remote", "--config", configPath],
      ...["--command", sql.map((s) => s.replace(/\s+/g, " ")).join("; ")],
    ],
    { cwd: EDITOR, encoding: "utf8" },
  );
  if (status !== 0) fail(`That didn't work.\n${stdout}${stderr}`);
  const answers = JSON.parse(stdout) as {
    results: Record<string, unknown>[];
  }[];
  return answers.map(({ results }) => results);
}

if (!(await Bun.file(configPath).exists()))
  fail(`There is no ${configPath}. Copy wrangler.shared.example.jsonc to it.`);

if (command === "list") {
  const [people, sites] = run([PEOPLE_SQL, SITES_SQL]);
  console.table(people);
  console.table(sites);
} else if (command === "site" && subject) {
  run(
    siteSql({
      id: subject,
      repo: need("repo"),
      installationId: need("installation"),
      origin: need("origin"),
      worker: need("worker"),
      workersHost: need("workers-host"),
      productionBranch: need("branch"),
      publish: need("publish") as "live" | "review",
    }),
  );
  console.log(`Saved ${subject}.`);
} else if (command === "invite" && subject) {
  const url = await editorUrl();
  const token = Buffer.from(
    crypto.getRandomValues(new Uint8Array(32)),
  ).toString("base64url");
  run(
    inviteSql({
      email: subject,
      name: options.name,
      sites: options.site,
      forgetDevices: options["forget-devices"],
      tokenHash: await hashToken(token),
    }),
  );
  console.log(
    `Send this to ${subject}, and nobody else. It works once, in the next ${INVITE_DAYS} days:\n\n${url}/#invite=${token}\n`,
  );
} else if (command === "remove" && subject) {
  if (options.site.length > 1) fail("It takes one --site at a time.");
  const [removed] = run(removeSql(subject, options.site[0]));
  if (!removed.length) fail(`There is no ${subject} to remove.`);
  console.log(`Removed ${subject}.`);
} else {
  fail(
    "It takes list, site <id>, invite <email>, or remove <email>. The top of scripts/people.ts has the rest.",
  );
}
