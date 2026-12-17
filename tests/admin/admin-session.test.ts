import { describe, expect, it } from "vitest";
import { createSession, isValidSession, SESSION_TTL_SECONDS } from "@/lib/admin-session";

const secret = "test-admin-token-123456";
const now = Date.UTC(2026, 11, 17, 12);

describe("admin session", () => {
  it("accepts a fresh session", () => {
    expect(isValidSession(createSession(secret, now), secret, now + 1000)).toBe(true);
  });

  it("expires after the TTL", () => {
    const session = createSession(secret, now);
    expect(isValidSession(session, secret, now + SESSION_TTL_SECONDS * 1000 + 1)).toBe(false);
  });

  it("is invalidated by rotating the token", () => {
    expect(isValidSession(createSession(secret, now), "another-admin-token-xyz", now)).toBe(false);
  });

  it("rejects tampered or malformed values", () => {
    const [expiresAt, mac] = createSession(secret, now).split(".");
    // Extending the expiry breaks the signature.
    expect(isValidSession(`${Number(expiresAt) + 86_400_000}.${mac}`, secret, now)).toBe(false);
    expect(isValidSession(`${expiresAt}.${"0".repeat(64)}`, secret, now)).toBe(false);
    for (const value of [undefined, "", "abc", `${expiresAt}.`, secret]) {
      expect(isValidSession(value, secret, now)).toBe(false);
    }
  });
});
