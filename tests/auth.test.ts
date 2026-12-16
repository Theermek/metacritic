import { describe, expect, it } from "vitest";
import { hasBearer, safeEqual } from "@/lib/auth";

const request = (authorization?: string) =>
  new Request("https://app.test/api/cron", { headers: authorization ? { authorization } : {} });

describe("hasBearer", () => {
  const secret = "s3cret-token-0123456789";

  it("accepts the exact bearer token", () => {
    expect(hasBearer(request(`Bearer ${secret}`), secret)).toBe(true);
    expect(hasBearer(request(`bearer ${secret}`), secret)).toBe(true);
  });

  it("rejects missing, malformed and wrong tokens", () => {
    expect(hasBearer(request(), secret)).toBe(false);
    expect(hasBearer(request(secret), secret)).toBe(false);
    expect(hasBearer(request(`Basic ${secret}`), secret)).toBe(false);
    expect(hasBearer(request(`Bearer ${secret}x`), secret)).toBe(false);
    expect(hasBearer(request("Bearer "), secret)).toBe(false);
  });
});

describe("safeEqual", () => {
  it("compares strings of different lengths without throwing", () => {
    expect(safeEqual("a", "abc")).toBe(false);
    expect(safeEqual("abc", "abc")).toBe(true);
  });
});
