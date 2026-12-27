/**
 * Sign-in with passkeys, for an editor that has its own list of people.
 *
 * Nobody can sign up. Whoever runs the editor adds a person and sends them a
 * link (scripts/people.ts), which works once, and is the only way to make a
 * passkey. Someone who loses their devices gets a new link.
 */

import type { D1Database } from "@cloudflare/workers-types";
import { passkey as passkeys } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { and, eq, gt, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { SignIn } from ".";
import * as schema from "../db/schema";
import { HttpError } from "../errors";
import { hashToken } from "./invite";

export interface PasskeyEnv {
  DB?: D1Database;
  /** Where the editor is served, such as "https://edit.example.com". */
  EDITOR_URL?: string;
  /** Signs the cookies. At least 32 random characters. */
  AUTH_SECRET?: string;
}

/** Names of the settings sign-in is missing. */
export const missingPasskeyVars = (env: PasskeyEnv): string[] => [
  ...(env.DB ? [] : ["DB"]),
  ...(env.EDITOR_URL ? [] : ["EDITOR_URL"]),
  ...((env.AUTH_SECRET ?? "").length >= 32 ? [] : ["AUTH_SECRET"]),
];

/** An invite that can still be used. */
const usable = async (token: string) =>
  and(
    eq(schema.invite.tokenHash, await hashToken(token)),
    isNull(schema.invite.usedAt),
    gt(schema.invite.expiresAt, new Date()),
  );

async function invited(d1: D1Database, token: string) {
  const [person] = await drizzle(d1)
    .select({ id: schema.user.id, name: schema.user.name })
    .from(schema.invite)
    .innerJoin(schema.user, eq(schema.user.id, schema.invite.userId))
    .where(await usable(token));
  return person as { id: string; name: string } | undefined;
}

const BAD_INVITE =
  "This link has expired or was already used. If you've made a passkey, sign in with it. Otherwise, ask whoever sent the link for a new one.";

function createAuth(env: PasskeyEnv) {
  const db = drizzle(env.DB!);
  const { hostname, origin } = new URL(env.EDITOR_URL!);
  const refuse = () =>
    new APIError("FORBIDDEN", { code: "BAD_INVITE", message: BAD_INVITE });

  return betterAuth({
    appName: "WebPress Editor",
    baseURL: origin,
    basePath: "/api/auth",
    secret: env.AUTH_SECRET,
    database: drizzleAdapter(db, { provider: "sqlite", schema }),
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    plugins: [
      passkeys({
        rpID: hostname,
        rpName: "WebPress Editor",
        origin,
        authenticatorSelection: {
          // Signing in asks for no name, so the passkey has to know whose it is.
          residentKey: "required",
          userVerification: "required",
        },
        registration: {
          requireSession: false,
          async resolveUser({ context }) {
            const person = context && (await invited(env.DB!, context));
            if (!person) throw refuse();
            return person;
          },
          /**
           * Uses up the invite. This runs for people who are signed in too, for
           * whom `resolveUser` doesn't, so an open session alone can't be turned
           * into a lasting passkey.
           */
          async afterVerification({ user, context }) {
            if (!context) throw refuse();
            const used = await db
              .update(schema.invite)
              .set({ usedAt: new Date() })
              .where(
                and(await usable(context), eq(schema.invite.userId, user.id)),
              )
              .returning();
            if (!used.length) throw refuse();
          },
        },
      }),
    ],
  });
}

/** Everything else better-auth can answer stays off. */
const AUTH_PATHS = new Set([
  "/api/auth/get-session",
  "/api/auth/sign-out",
  "/api/auth/passkey/generate-register-options",
  "/api/auth/passkey/verify-registration",
  "/api/auth/passkey/generate-authenticate-options",
  "/api/auth/passkey/verify-authentication",
]);

const made = new WeakMap<D1Database, ReturnType<typeof createAuth>>();

export function passkeyAuth(env: PasskeyEnv) {
  const missing = missingPasskeyVars(env);
  if (missing.length)
    throw new HttpError(
      503,
      `Nobody can sign in yet: the editor needs ${missing.join(" and ")} set.`,
    );
  const auth = made.get(env.DB!) ?? createAuth(env);
  made.set(env.DB!, auth);
  return auth;
}

export function passkeySignIn(env: PasskeyEnv): SignIn {
  const auth = () => passkeyAuth(env);
  return {
    kind: "passkey",
    unprotected: null,

    async identify(request) {
      const found = await auth().api.getSession({
        headers: request.headers,
        // The browser renews its session itself, where it can get the cookie.
        query: { disableRefresh: true },
      });
      if (!found)
        throw new HttpError(401, "You're not signed in.", {
          signIn: "passkey",
        });
      const { id, name, email } = found.user;
      return { id, name, email };
    },

    async answer(request) {
      const { pathname } = new URL(request.url);
      if (AUTH_PATHS.has(pathname)) return auth().handler(request);
      if (pathname !== "/api/invite" || request.method !== "POST") return null;

      auth();
      const { token } = (await request.json().catch(() => ({}))) as {
        token?: unknown;
      };
      const person =
        typeof token === "string" && (await invited(env.DB!, token));
      if (!person) throw new HttpError(404, BAD_INVITE);
      return Response.json({ name: person.name });
    },
  };
}
