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
 * Configured via CF_ACCESS_TEAM_DOMAIN + CF_ACCESS_AUD (see setup:editor). When
 * both are present, verification is MANDATORY and unauthenticated requests are
 * rejected. When absent (local `wrangler dev`, or a not-yet-hardened install),
 * we fall back to the injected email header so development still works — a
 * deployment reachable from the internet MUST set both vars.
 */

import type { Author } from "./git/github";

export class AuthError extends Error {}

interface AccessEnv {
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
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
 * Resolve the authenticated editor for a request. Verifies the Access JWT when
 * CF_ACCESS_TEAM_DOMAIN + CF_ACCESS_AUD are configured (fail-closed); otherwise
 * falls back to the injected email header for local/unhardened development.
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

  // Unhardened / local dev: trust the Access-injected email header, synthesizing
  // a placeholder when even that is absent (bare `wrangler dev`). This path is
  // NOT a security boundary — a deployment exposed to the internet MUST set the
  // two vars above so the JWT is actually verified.
  const email =
    request.headers.get("Cf-Access-Authenticated-User-Email") ??
    "editor@webpress";
  return { name: email, email };
}
