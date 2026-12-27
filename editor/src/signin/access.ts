/**
 * Sign-in with Cloudflare Access.
 *
 * Access sits in front of the editor's hostname and adds two headers: the
 * person's email, and a JWT signed by the team's keys. The email header proves
 * nothing, since anything that reaches the Worker another way can set it, so
 * the JWT is what gets checked: its signature, its issuer, and the application
 * it was made for. Without that last check, a token for any other application
 * on the same team would open this one.
 *
 * This fails closed. With its settings missing, the editor refuses everyone, so
 * a half-configured deploy can't pass for a working one. `REQUIRE_ACCESS:
 * "false"` turns the check off for local development, and the editor shows a
 * banner while it is off.
 */

import type { Identity, SignIn } from ".";
import { HttpError } from "../errors";

export interface AccessEnv {
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  /** Set to "false" ONLY for local development. Absence means enforce. */
  REQUIRE_ACCESS?: string;
}

const enforcing = (env: AccessEnv) =>
  (env.REQUIRE_ACCESS ?? "true").toLowerCase() !== "false";

/** Names of the variables sign-in is missing. */
export const missingAccessVars = (env: AccessEnv): string[] =>
  enforcing(env)
    ? (["CF_ACCESS_TEAM_DOMAIN", "CF_ACCESS_AUD"] as const).filter(
        (name) => !env[name],
      )
    : [];

/** Accepts "team", "team.cloudflareaccess.com", or a full URL. */
export function teamOrigin(domain: string): string {
  const d = domain
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
  return `https://${d.includes(".") ? d : `${d}.cloudflareaccess.com`}`;
}

const malformed = () => new HttpError(401, "Malformed Access token.");

function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  let bin: string;
  try {
    bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  } catch {
    throw malformed();
  }
  const bytes = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function decode(part: string): Record<string, unknown> {
  const text = new TextDecoder().decode(b64urlToBytes(part));
  try {
    return JSON.parse(text);
  } catch {
    throw malformed();
  }
}

/** The key that signed a token, by its id. */
export type KeyLookup = (kid: string) => Promise<CryptoKey | undefined>;

const KEYS_TTL_MS = 60 * 60 * 1000;
/** Tokens naming made-up keys must not cause a request each. */
const REFETCH_MS = 60 * 1000;
const cache = new Map<string, { at: number; keys: Map<string, CryptoKey> }>();

/** The team's signing keys. Access rotates them, so an unknown id refetches. */
function teamKeys(origin: string): KeyLookup {
  return async (kid) => {
    const had = cache.get(origin);
    const age = had ? Date.now() - had.at : Infinity;
    if (had && age < (had.keys.has(kid) ? KEYS_TTL_MS : REFETCH_MS))
      return had.keys.get(kid);

    const res = await fetch(`${origin}/cdn-cgi/access/certs`);
    if (!res.ok)
      throw new HttpError(502, "Couldn't fetch Cloudflare Access's keys.");
    const { keys } = (await res.json()) as {
      keys: (JsonWebKey & { kid: string })[];
    };
    const imported = new Map<string, CryptoKey>();
    for (const { kid: id, kty, n, e } of keys) {
      if (kty !== "RSA") continue;
      const key = await crypto.subtle.importKey(
        "jwk",
        { kty, n, e, alg: "RS256", ext: true },
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"],
      );
      imported.set(id, key);
    }
    cache.set(origin, { at: Date.now(), keys: imported });
    return imported.get(kid);
  };
}

/** Allowance for clocks that disagree. */
const SKEW_S = 60;

/** Check an Access JWT and return who it is for. */
export async function verifyAccessJwt(
  token: string,
  { origin, aud, key }: { origin: string; aud: string; key: KeyLookup },
): Promise<Identity> {
  const parts = token.split(".");
  if (parts.length !== 3) throw malformed();
  const [rawHeader, rawPayload, rawSignature] = parts;

  const header = decode(rawHeader);
  if (header.alg !== "RS256")
    throw new HttpError(401, "Unsupported Access token algorithm.");
  const signer = await key(String(header.kid));
  if (!signer) throw new HttpError(401, "Access token has an unknown key.");
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    signer,
    b64urlToBytes(rawSignature),
    new TextEncoder().encode(`${rawHeader}.${rawPayload}`),
  );
  if (!valid) throw new HttpError(401, "Access token has a bad signature.");

  const claims = decode(rawPayload);
  if (![claims.aud].flat().includes(aud))
    throw new HttpError(403, "Access token is for a different application.");
  if (claims.iss !== origin)
    throw new HttpError(403, "Access token is from a different team.");
  const now = Date.now() / 1000;
  if (typeof claims.exp !== "number" || now > claims.exp + SKEW_S)
    throw new HttpError(401, "Your sign-in has expired. Reload the page.");
  if (typeof claims.nbf === "number" && now + SKEW_S < claims.nbf)
    throw new HttpError(401, "Access token isn't valid yet.");

  const email =
    typeof claims.email === "string" ? claims.email.trim().toLowerCase() : "";
  if (!email) throw new HttpError(403, "Access token has no email.");
  return { id: email, name: email, email };
}

export function accessSignIn(env: AccessEnv): SignIn {
  return {
    kind: "access",
    unprotected: enforcing(env) ? null : 'REQUIRE_ACCESS is set to "false"',

    async identify(request) {
      if (!enforcing(env)) {
        const email =
          request.headers.get("Cf-Access-Authenticated-User-Email") ||
          "editor@localhost";
        return { id: email, name: email, email };
      }

      const missing = missingAccessVars(env);
      if (missing.length)
        throw new HttpError(
          503,
          `Nobody can sign in yet: the editor needs ${missing.join(" and ")} set.`,
        );
      const token = request.headers.get("Cf-Access-Jwt-Assertion");
      if (!token)
        throw new HttpError(401, "Not signed in through Cloudflare Access.");
      const origin = teamOrigin(env.CF_ACCESS_TEAM_DOMAIN!);
      return verifyAccessJwt(token, {
        origin,
        aud: env.CF_ACCESS_AUD!,
        key: teamKeys(origin),
      });
    },
  };
}
