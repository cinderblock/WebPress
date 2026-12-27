/**
 * Signs real tokens with a key made here, so the checks are run for real. Every
 * refusal below is a way someone could otherwise get in.
 */

import { beforeAll, describe, expect, test } from "bun:test";
import { HttpError } from "../errors";
import {
  accessSignIn,
  missingAccessVars,
  teamOrigin,
  verifyAccessJwt,
} from "./access";

const ORIGIN = "https://team.cloudflareaccess.com";
const AUD = "the-editor";
const ENV = { CF_ACCESS_TEAM_DOMAIN: "team", CF_ACCESS_AUD: AUD };

const encode = (data: string | ArrayBuffer) =>
  Buffer.from(data as string).toString("base64url");
const makeKeys = () =>
  crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );

let ours: CryptoKeyPair;
let theirs: CryptoKeyPair;
beforeAll(async () => {
  [ours, theirs] = await Promise.all([makeKeys(), makeKeys()]);
});

async function sign(
  claims: Record<string, unknown> = {},
  { alg = "RS256", kid = "k1", pair = ours } = {},
) {
  const now = Math.floor(Date.now() / 1000);
  const input = [
    { alg, kid },
    {
      aud: [AUD],
      email: "Jane@Example.com",
      iss: ORIGIN,
      exp: now + 600,
      ...claims,
    },
  ]
    .map((part) => encode(JSON.stringify(part)))
    .join(".");
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    pair.privateKey,
    new TextEncoder().encode(input),
  );
  return `${input}.${encode(signature)}`;
}

const verify = (token: string) =>
  verifyAccessJwt(token, {
    origin: ORIGIN,
    aud: AUD,
    key: async (kid) => (kid === "k1" ? ours.publicKey : undefined),
  });

describe("verifyAccessJwt", () => {
  test("accepts a token signed for this editor", async () => {
    expect(await verify(await sign())).toEqual({
      id: "jane@example.com",
      name: "jane@example.com",
      email: "jane@example.com",
    });
  });

  const past = Date.now() / 1000 - 3600;
  test.each([
    [
      "another application",
      { aud: ["something-else"] },
      "different application",
    ],
    [
      "another team",
      { iss: "https://evil.cloudflareaccess.com" },
      "different team",
    ],
    ["no issuer", { iss: undefined }, "different team"],
    ["an expired sign-in", { exp: past }, "expired"],
    ["no expiry", { exp: undefined }, "expired"],
    ["a token from the future", { nbf: past + 7200 }, "isn't valid yet"],
    ["no email", { email: undefined }, "no email"],
  ])("refuses %s", async (_, claims, why) => {
    expect(verify(await sign(claims))).rejects.toThrow(why);
  });

  test("refuses a signature that isn't the team's", async () => {
    expect(verify(await sign({}, { pair: theirs }))).rejects.toThrow(
      "bad signature",
    );
    expect(verify(await sign({}, { kid: "k2" }))).rejects.toThrow(
      "unknown key",
    );
    expect(verify(await sign({}, { alg: "none" }))).rejects.toThrow(
      "algorithm",
    );
  });

  test("refuses changed claims", async () => {
    const [header, , signature] = (await sign()).split(".");
    const [, claims] = (await sign({ email: "eve@example.com" })).split(".");
    expect(verify(`${header}.${claims}.${signature}`)).rejects.toThrow(
      "bad signature",
    );
  });

  test("refuses nonsense as a sign-in problem, not a crash", async () => {
    for (const token of ["", "a.b", "a.b.c", "!!.!!.!!"])
      expect(verify(token)).rejects.toThrow(HttpError);
  });
});

describe("accessSignIn", () => {
  const request = (headers: Record<string, string> = {}) =>
    new Request("https://edit.example/api/me", { headers });
  const forged = { "Cf-Access-Authenticated-User-Email": "eve@example.com" };

  test("refuses everyone when it isn't set up", () => {
    expect(accessSignIn({}).identify(request(forged))).rejects.toMatchObject({
      status: 503,
    });
    expect(missingAccessVars({})).toEqual([
      "CF_ACCESS_TEAM_DOMAIN",
      "CF_ACCESS_AUD",
    ]);
  });

  test("doesn't believe the email header", () => {
    expect(accessSignIn(ENV).identify(request(forged))).rejects.toMatchObject({
      status: 401,
    });
  });

  test('is only off when told "false", and says so', async () => {
    for (const value of ["no", "0", "true", ""])
      expect(
        accessSignIn({ REQUIRE_ACCESS: value }).identify(request()),
      ).rejects.toThrow(HttpError);

    const off = accessSignIn({ REQUIRE_ACCESS: "false" });
    expect(off.unprotected).toContain("REQUIRE_ACCESS");
    expect(accessSignIn(ENV).unprotected).toBeNull();
    expect((await off.identify(request())).email).toBe("editor@localhost");
  });
});

test("teamOrigin takes a name, a domain, or a URL", () => {
  for (const domain of [
    "team",
    "team.cloudflareaccess.com",
    "https://team.cloudflareaccess.com/",
  ])
    expect(teamOrigin(domain)).toBe(ORIGIN);
});
