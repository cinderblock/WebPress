/**
 * The shared editor's database: who the people are, which sites there are, and
 * who edits what. After changing it, run `bun run db:generate`.
 */

import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

const date = (name: string) => integer(name, { mode: "timestamp_ms" });
const id = () => text("id").primaryKey();
const userId = () =>
  text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });

// ---- better-auth's tables, with the fields it names --------------------------

export const user = sqliteTable("user", {
  id: id(),
  /** Commits are authored with the name and email. */
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull(),
  image: text("image"),
  createdAt: date("created_at").notNull(),
  updatedAt: date("updated_at").notNull(),
});

export const session = sqliteTable(
  "session",
  {
    id: id(),
    expiresAt: date("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: date("created_at").notNull(),
    updatedAt: date("updated_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: userId(),
  },
  (t) => [index("session_user").on(t.userId)],
);

/** For signing in through other services. Unused, but better-auth expects it. */
export const account = sqliteTable(
  "account",
  {
    id: id(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: userId(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: date("access_token_expires_at"),
    refreshTokenExpiresAt: date("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: date("created_at").notNull(),
    updatedAt: date("updated_at").notNull(),
  },
  (t) => [index("account_user").on(t.userId)],
);

/** The challenge of each sign-in that's under way. */
export const verification = sqliteTable(
  "verification",
  {
    id: id(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: date("expires_at").notNull(),
    createdAt: date("created_at").notNull(),
    updatedAt: date("updated_at").notNull(),
  },
  (t) => [index("verification_identifier").on(t.identifier)],
);

export const passkey = sqliteTable(
  "passkey",
  {
    id: id(),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    userId: userId(),
    credentialID: text("credential_id").notNull().unique(),
    counter: integer("counter").notNull(),
    deviceType: text("device_type").notNull(),
    backedUp: integer("backed_up", { mode: "boolean" }).notNull(),
    transports: text("transports"),
    createdAt: date("created_at"),
    aaguid: text("aaguid"),
  },
  (t) => [index("passkey_user").on(t.userId)],
);

// ---- the editor's own ---------------------------------------------------------

/** A link that lets one person make one passkey. */
export const invite = sqliteTable("invite", {
  /** SHA-256 of the link's token. The token itself isn't kept anywhere. */
  tokenHash: text("token_hash").primaryKey(),
  userId: userId(),
  expiresAt: date("expires_at").notNull(),
  usedAt: date("used_at"),
});

/** See `Site` in ../sites.ts. */
export const site = sqliteTable("site", {
  id: id(),
  repo: text("repo").notNull().unique(),
  installationId: text("installation_id").notNull(),
  productionBranch: text("production_branch").notNull(),
  origin: text("origin").notNull(),
  worker: text("worker").notNull(),
  workersHost: text("workers_host").notNull(),
  publish: text("publish", { enum: ["review", "live"] }).notNull(),
});

/** Who can edit which site. */
export const member = sqliteTable(
  "member",
  {
    siteId: text("site_id")
      .notNull()
      .references(() => site.id, { onDelete: "cascade" }),
    userId: userId(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.siteId] })],
);
