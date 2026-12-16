import { describe, expect, it } from "vitest";
import { parseEnv } from "@/lib/env";

const base = {
  DATABASE_URL: "postgresql://user:pass@host/db?sslmode=require",
  CRON_SECRET: "x".repeat(16),
  ADMIN_TOKEN: "y".repeat(16),
};

describe("parseEnv", () => {
  it("applies defaults", () => {
    const env = parseEnv(base);
    expect(env.APP_TZ).toBe("Europe/Moscow");
    expect(env.GAMES_PER_RUN).toBe(20);
    expect(env.GEMINI_API_KEY).toBeUndefined();
    expect(env.LLM_MODEL_SUMMARY).toBe("gemini-3.5-flash-lite");
  });

  it("treats empty strings as unset", () => {
    expect(parseEnv({ ...base, YOUTUBE_API_KEY: "" }).YOUTUBE_API_KEY).toBeUndefined();
  });

  it("rejects short secrets", () => {
    expect(() => parseEnv({ ...base, ADMIN_TOKEN: "short" })).toThrow(/ADMIN_TOKEN/);
  });
});
