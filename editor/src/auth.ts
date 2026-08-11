/**
 * Cloudflare Access authentication for the editor Worker.
 *
 * Access sits in front of the editor's hostname and injects both the
 * authenticated email (`Cf-Access-Authenticated-User-Email`) and a signed JWT
 * (`Cf-Access-Jwt-Assertion`). The email header ALONE is not a security
 * boundary: anything that reaches the Worker on an un-gated path (e.g. its
 * `*.workers.dev` URL) can simply set that header. The JWT is the boundary —
 * it's signed by Cloudflare and cannot be forged, so we verify it here against
 * the team's public JWKS and pin the application `aud`.
 *
 * Configured via CF_ACCESS_TEAM_DOMAIN + CF_ACCESS_AUD (see setup:editor).
 *
 * This FAILS CLOSED. An earlier version fell back to trusting the email header
 * whenever the two vars were absent — which is the shipped default — so a
 * fresh deploy was open to anyone who knew its URL, and looked completely
 * normal while being so. Misconfiguration must not be indistinguishable from
 * correct configuration.
 *
 * `REQUIRE_ACCESS: "false"` is the deliberate, visible escape hatch for local
 * development. It has to be written down to take effect, and the UI shows a
 * banner while it is set.
 */

import type { Author } from "./git/github";

export class AuthError extends Error {}

export interface AccessEnv {
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  /** Set to "false" ONLY for local dev. Absence means enforce. */
  REQUIRE_ACCESS?: string;
}

/** Absence means enforce: the insecure state has to be written down. */
export function enforcing(env: AccessEnv): boolean {
  return (env.REQUIRE_ACCESS ?? "true").toLowerCase() !== "false";
}

/** Why the editor is unprotected, or null when it is protected. */
export function unprotectedReason(env: AccessEnv): string | null {
  if (!enforcing(env)) return "REQUIRE_ACCESS is set to false";
  if (!env.CF_ACCESS_TEAM_DOMAIN) return "CF_ACCESS_TEAM_DOMAIN is not set";
  if (!env.CF_ACCESS_AUD) return "CF_ACCESS_AUD is not set";
  return null;
}

// ---- base64url --------------------------------------------------------------

function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 =
    s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
function b64urlToString(s: string): string {
  return new TextDecoder().decode(b64urlToBytes(s));
}

// ---- JWKS (cached per isolate) ----------------------------------------------

interface Jwk {
  kid: string;
  kty: string;
  n: string;
  e: string;
  alg?: string;
}
interface JwksCache {
  domain: string;
  keys: Map<string, CryptoKey>;
  fetchedAt: number;
}
let jwksCache: JwksCache | null = null;
const JWKS_TTL_MS = 60 * 60 * 1000; // 1h — Access rotates keys slowly.

async function getSigningKey(
  teamDomain: string,
  kid: string,
): Promise<CryptoKey> {
  const fresh =
    jwksCache &&
    jwksCache.domain === teamDomain &&
    Date.now() - jwksCache.fetchedAt < JWKS_TTL_MS;
  if (fresh && jwksCache!.keys.has(kid)) return jwksCache!.keys.get(kid)!;

  const res = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`);
  if (!res.ok) throw new AuthError(`Access JWKS fetch failed: ${res.status}`);
  const { keys } = (await res.json()) as { keys: Jwk[] };
  const imported = new Map<string, CryptoKey>();
  for (const jwk of keys) {
    if (jwk.kty !== "RSA") continue;
    const key = await crypto.subtle.importKey(
      "jwk",
      { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    imported.set(jwk.kid, key);
  }
  jwksCache = { domain: teamDomain, keys: imported, fetchedAt: Date.now() };
  const key = imported.get(kid);
  if (!key) throw new AuthError("Access token signed by an unknown key.");
  return key;
}

// ---- verification -----------------------------------------------------------

interface AccessClaims {
  aud?: string | string[];
  email?: string;
  iss?: string;
  exp?: number;
  nbf?: number;
}

/**
 * Verify a Cloudflare Access JWT and return its claims. Throws AuthError on any
 * failure (bad signature, wrong audience, expired, malformed).
 */
async function verifyAccessJwt(
  token: string,
  teamDomain: string,
  aud: string,
): Promise<AccessClaims> {
  const parts = token.split(".");
  if (parts.length !== 3) throw new AuthError("Malformed Access token.");
  const [headerB64, payloadB64, sigB64] = parts;

  const header = JSON.parse(b64urlToString(headerB64)) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== "RS256")
    throw new AuthError(`Unexpected token alg: ${header.alg}`);
  if (!header.kid) throw new AuthError("Access token has no key id.");

  const key = await getSigningKey(teamDomain, header.kid);
  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    b64urlToBytes(sigB64),
    signingInput,
  );
  if (!valid) throw new AuthError("Access token signature invalid.");

  const claims = JSON.parse(b64urlToString(payloadB64)) as AccessClaims;

  const now = Math.floor(Date.now() / 1000);
  if (typeof claims.exp === "number" && claims.exp < now)
    throw new AuthError("Access token expired.");
  if (typeof claims.nbf === "number" && claims.nbf > now + 60)
    throw new AuthError("Access token not yet valid.");
  if (claims.iss !== `https://${teamDomain}`)
    throw new AuthError("Access token issuer mismatch.");

  const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!auds.includes(aud))
    throw new AuthError("Access token audience mismatch.");

  if (!claims.email) throw new AuthError("Access token has no email claim.");
  return claims;
}

/**
 * Resolve the authenticated editor for a request.
 *
 * The editor commits to the repository as a trusted GitHub App, so this check
 * is the only thing between the public internet and write access. It refuses
 * to run unconfigured.
 */
export async function authenticate(
  request: Request,
  env: AccessEnv,
): Promise<Author> {
  const teamDomain = env.CF_ACCESS_TEAM_DOMAIN?.replace(
    /^https?:\/\//i,
    "",
  ).replace(/\/$/, "");
  const aud = env.CF_ACCESS_AUD;

  if (teamDomain && aud) {
    const token = request.headers.get("Cf-Access-Jwt-Assertion");
    if (!token)
      throw new AuthError("No Cloudflare Access token — request not gated.");
    const claims = await verifyAccessJwt(token, teamDomain, aud);
    const email = claims.email!;
    return { name: email, email };
  }

  // Not configured. Refuse, unless someone explicitly opted out for local dev.
  if (enforcing(env)) {
    throw new AuthError(
      `Editor is not protected: ${unprotectedReason(env)}. Set ` +
        "CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD (see `bun run setup:editor`), " +
        'or set REQUIRE_ACCESS: "false" for local development.',
    );
  }

  // Local development only. NOT a security boundary: this header is trivially
  // forged by anything that can reach the Worker directly.
  const email =
    request.headers.get("Cf-Access-Authenticated-User-Email") ??
    "editor@webpress";
  return { name: email, email };
}
