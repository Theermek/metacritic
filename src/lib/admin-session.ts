import { createHmac } from "node:crypto";
import { safeEqual } from "./auth";

export const ADMIN_COOKIE = "mc_admin";
export const SESSION_TTL_SECONDS = 12 * 60 * 60;

const sign = (expiresAt: number, secret: string) =>
  createHmac("sha256", secret).update(`admin-session:${expiresAt}`).digest("hex");

/**
 * Stateless admin session: `<expiresAt>.<hmac>` keyed by ADMIN_TOKEN. The token itself never reaches
 * the browser, and rotating ADMIN_TOKEN invalidates every session.
 */
export function createSession(secret: string, now = Date.now()): string {
  const expiresAt = now + SESSION_TTL_SECONDS * 1000;
  return `${expiresAt}.${sign(expiresAt, secret)}`;
}

export function isValidSession(value: string | undefined, secret: string, now = Date.now()): boolean {
  const match = /^(\d{13})\.([0-9a-f]{64})$/.exec(value ?? "");
  if (!match) return false;
  const expiresAt = Number(match[1]);
  return expiresAt > now && safeEqual(match[2], sign(expiresAt, secret));
}
