/**
 * Tests for the editor's access decision.
 *
 * These matter more than most: the editor commits to the repository as a
 * trusted GitHub App, so this function is the only thing standing between the
 * public internet and write access. The case that must never regress is an
 * UNCONFIGURED deployment being treated as fine.
 */

import { describe, expect, test } from "bun:test";
import {
  authenticate,
  AuthError,
  enforcing,
  unprotectedReason,
  type AccessEnv,
} from "./auth";

const CONFIGURED: AccessEnv = {
  CF_ACCESS_TEAM_DOMAIN: "team",
  CF_ACCESS_AUD: "aud123",
};

const req = (headers: Record<string, string> = {}) =>
  new Request("https://edit.example.workers.dev/api/files", { headers });

describe("enforcing", () => {
  test("absence means enforce — the insecure state must be written down", () => {
    expect(enforcing({})).toBe(true);
    expect(enforcing({ REQUIRE_ACCESS: "true" })).toBe(true);
  });

  test("only an explicit false opts out", () => {
    expect(enforcing({ REQUIRE_ACCESS: "false" })).toBe(false);
    expect(enforcing({ REQUIRE_ACCESS: "FALSE" })).toBe(false);
    // Anything else is not an opt-out.
    expect(enforcing({ REQUIRE_ACCESS: "no" })).toBe(true);
    expect(enforcing({ REQUIRE_ACCESS: "0" })).toBe(true);
  });
});

describe("unprotectedReason", () => {
  test("is null only when actually protected", () => {
    expect(unprotectedReason(CONFIGURED)).toBeNull();
  });

  test("names what is missing", () => {
    expect(unprotectedReason({})).toBe("CF_ACCESS_TEAM_DOMAIN is not set");
    expect(unprotectedReason({ CF_ACCESS_TEAM_DOMAIN: "t" })).toBe(
      "CF_ACCESS_AUD is not set",
    );
    expect(unprotectedReason({ ...CONFIGURED, REQUIRE_ACCESS: "false" })).toBe(
      "REQUIRE_ACCESS is set to false",
    );
  });
});

describe("authenticate", () => {
  test("REFUSES when unconfigured — the whole point", async () => {
    // Previously this returned a synthetic identity and allowed commits.
    expect(authenticate(req(), {})).rejects.toThrow(AuthError);
  });

  test("refuses even when a forged identity header is supplied", async () => {
    const forged = req({
      "Cf-Access-Authenticated-User-Email": "attacker@example.com",
    });
    expect(authenticate(forged, {})).rejects.toThrow(AuthError);
  });

  test("refuses a configured deployment with no Access token", async () => {
    expect(authenticate(req(), CONFIGURED)).rejects.toThrow(
      /not gated|No Cloudflare Access token/,
    );
  });

  test("explains how to fix it", async () => {
    await expect(authenticate(req(), {})).rejects.toThrow(
      /CF_ACCESS_TEAM_DOMAIN/,
    );
  });

  test("allows the header fallback ONLY with an explicit opt-out", async () => {
    const who = await authenticate(
      req({ "Cf-Access-Authenticated-User-Email": "dev@example.com" }),
      { REQUIRE_ACCESS: "false" },
    );
    expect(who.email).toBe("dev@example.com");
  });

  test("synthesizes a local identity for bare wrangler dev", async () => {
    const who = await authenticate(req(), { REQUIRE_ACCESS: "false" });
    expect(who.email).toBe("editor@webpress");
  });
});
