// Runs against the real database: RUN_DB_TESTS=1 npm test. Rows use a unique prefix and are removed afterwards.
import { config } from "dotenv";
import { and, eq, like, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

config({ path: [".env.local", ".env"], quiet: true });

const enabled = process.env.RUN_DB_TESTS === "1";
const prefix = `itest-${Date.now()}`;

describe.skipIf(!enabled)("db schema", async () => {
  const { db } = await import("@/lib/db/client");
  const { crawlJobs, crawlRuns, gamePlatforms, games, similarGames } = await import("@/lib/db/schema");

  afterAll(async () => {
    await db().delete(games).where(like(games.slug, `${prefix}%`));
    await db().delete(crawlRuns).where(eq(crawlRuns.source, prefix));
  });

  it("stores a game with platforms, search vector and similar games", async () => {
    const [a, b] = await db()
      .insert(games)
      .values([
        { slug: `${prefix}-a`, title: "Titan Hunter", description: "Fight giant titans", genres: ["Action"] },
        { slug: `${prefix}-b`, title: "Other Game", genres: ["Action", "RPG"] },
      ])
      .returning();

    await db()
      .insert(gamePlatforms)
      .values([
        { gameId: a.id, platformSlug: "pc", platformName: "PC", metascore: 82, userscore: 7.9 },
        { gameId: a.id, platformSlug: "playstation-5", platformName: "PlayStation 5", isLead: true },
      ]);
    await db().insert(similarGames).values({ gameId: a.id, similarGameId: b.id, score: 0.5 });

    const platforms = await db().select().from(gamePlatforms).where(eq(gamePlatforms.gameId, a.id));
    expect(platforms.find((p) => p.platformSlug === "pc")?.userscore).toBe(7.9);
    expect(platforms.find((p) => p.platformSlug === "playstation-5")?.userscore).toBeNull();

    const found = await db()
      .select({ slug: games.slug })
      .from(games)
      .where(and(like(games.slug, `${prefix}%`), sql`${games.searchVector} @@ plainto_tsquery('english', 'titans')`));
    expect(found.map((r) => r.slug)).toEqual([`${prefix}-a`]);

    const fuzzy = await db()
      .select({ slug: games.slug })
      .from(games)
      .where(and(like(games.slug, `${prefix}%`), sql`${games.title} % 'titan huntr'`));
    expect(fuzzy.map((r) => r.slug)).toEqual([`${prefix}-a`]);
  });

  it("rejects out-of-range scores and self-similarity", async () => {
    const [g] = await db().insert(games).values({ slug: `${prefix}-c`, title: "C" }).returning();
    await expect(
      db().insert(gamePlatforms).values({ gameId: g.id, platformSlug: "pc", platformName: "PC", metascore: 101 }),
    ).rejects.toThrow();
    await expect(db().insert(similarGames).values({ gameId: g.id, similarGameId: g.id, score: 1 })).rejects.toThrow();
  });

  it("allows only one running crawl", async () => {
    const day = "2000-01-01";
    // Skip if a real run is in progress right now — the invariant is exactly what we're testing.
    const active = await db().select().from(crawlRuns).where(eq(crawlRuns.status, "running"));
    if (active.length > 0) return;

    const [run] = await db().insert(crawlRuns).values({ trigger: "manual", day, source: prefix }).returning();
    await expect(db().insert(crawlRuns).values({ trigger: "cron", day, source: prefix })).rejects.toThrow();

    await db().insert(crawlJobs).values({ runId: run.id, day, slug: `${prefix}-a` });
    await db().update(crawlRuns).set({ status: "succeeded" }).where(eq(crawlRuns.id, run.id));
    await db().insert(crawlRuns).values({ trigger: "cron", day, source: prefix, status: "succeeded" });
  });
});
