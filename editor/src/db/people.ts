/**
 * The SQL behind scripts/people.ts, which `wrangler d1 execute` runs. That takes
 * text and no parameters, so everything here goes through `quote`.
 *
 * Naming a person or a site that isn't in the database makes the statement fail:
 * the lookup finds null, and no column here takes one.
 */

import type { Site } from "../sites";

export const INVITE_DAYS = 7;

function quote(value: string | number): string {
  if (typeof value === "number") return String(value);
  if (/\p{Cc}/u.test(value))
    throw new Error(`"${value}" has a character that can't be used.`);
  return `'${value.replaceAll("'", "''")}'`;
}

const values = (...all: (string | number)[]) => all.map(quote).join(", ");

function mustMatch(what: string, value: string, pattern: RegExp): string {
  if (!pattern.test(value)) throw new Error(`"${value}" isn't ${what}.`);
  return value;
}

const emailOf = (email: string) =>
  mustMatch(
    "an email address",
    email.trim().toLowerCase(),
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  );
const person = (email: string) =>
  `(SELECT id FROM user WHERE email = ${quote(emailOf(email))})`;
const siteNamed = (id: string) =>
  `(SELECT id FROM site WHERE id = ${quote(id)})`;

/** Add a site, or change one. */
export function siteSql(site: Site): string[] {
  mustMatch("a short name, such as jane", site.id, /^[a-z0-9][a-z0-9-]*$/);
  mustMatch("a repository, as owner/name", site.repo, /^[\w.-]+\/[\w.-]+$/);
  mustMatch("an installation's number", site.installationId, /^\d+$/);
  mustMatch(
    "an address such as https://example.com, with nothing after it",
    site.origin,
    /^https:\/\/[a-z0-9.-]+$/,
  );
  mustMatch("a Worker's name", site.worker, /^[a-z0-9-]+$/);
  mustMatch(
    "an account's address, such as name.workers.dev",
    site.workersHost,
    /^[a-z0-9-]+\.workers\.dev$/,
  );
  mustMatch('"live" or "review"', site.publish, /^(live|review)$/);
  const columns = [
    ["repo", site.repo],
    ["installation_id", site.installationId],
    ["production_branch", site.productionBranch],
    ["origin", site.origin],
    ["worker", site.worker],
    ["workers_host", site.workersHost],
    ["publish", site.publish],
  ];
  const names = columns.map(([name]) => name);
  return [
    `INSERT INTO site (id, ${names.join(", ")})
     VALUES (${values(site.id, ...columns.map(([, value]) => value))})
     ON CONFLICT (id) DO UPDATE SET ${names.map((n) => `${n} = excluded.${n}`).join(", ")}`,
  ];
}

/** Make a link for someone, who may be new. It replaces any they hadn't used. */
export function inviteSql(
  args: {
    email: string;
    /** Needed for someone new. */
    name?: string;
    /** More sites they can edit. */
    sites: string[];
    /** Their devices are lost or stolen: sign them out, and drop their passkeys. */
    forgetDevices: boolean;
    tokenHash: string;
  },
  now = Date.now(),
): string[] {
  const who = person(args.email);
  const expires = now + INVITE_DAYS * 24 * 60 * 60 * 1000;
  const name = args.name?.trim();
  return [
    ...(name
      ? [
          `INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
           VALUES (${values(crypto.randomUUID(), name, emailOf(args.email), 1, now, now)})
           ON CONFLICT (email) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at`,
        ]
      : []),
    `DELETE FROM invite WHERE user_id = ${who}`,
    `INSERT INTO invite (token_hash, user_id, expires_at)
     VALUES (${quote(args.tokenHash)}, ${who}, ${expires})`,
    ...args.sites.map(
      (id) => `INSERT INTO member (site_id, user_id)
               VALUES (${siteNamed(id)}, ${who}) ON CONFLICT DO NOTHING`,
    ),
    ...(args.forgetDevices
      ? [
          `DELETE FROM passkey WHERE user_id = ${who}`,
          `DELETE FROM session WHERE user_id = ${who}`,
        ]
      : []),
  ];
}

/** Take someone off a site or, with none given, out of the editor. */
export const removeSql = (email: string, site?: string): string[] => [
  site
    ? `DELETE FROM member WHERE user_id = ${person(email)} AND site_id = ${quote(site)} RETURNING user_id`
    : `DELETE FROM user WHERE email = ${quote(emailOf(email))} RETURNING id`,
];

export const PEOPLE_SQL = `SELECT name, email,
  (SELECT group_concat(site_id, ', ') FROM member WHERE user_id = user.id) AS sites,
  (SELECT count(*) FROM passkey WHERE user_id = user.id) AS passkeys
  FROM user ORDER BY name`;

export const SITES_SQL =
  "SELECT id, repo, origin, production_branch, publish FROM site ORDER BY id";
