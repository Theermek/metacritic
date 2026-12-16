// RUN_DB_TESTS=1 npm test — test games live next to the real catalog, so assertions only look at test rows.
import { config } from "dotenv";
import { inArray, like } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

config({ path: [".env.local", ".env"], quiet: true });

const enabled = process.env.RUN_DB_TESTS === "1";
const prefix = `itest-sim-${Date.now()}`;

/** 768-dim vector pointing mostly along `axis`, tilted towards `tilt` by `amount`. */
const vector = (axis: number, tilt?: number, amount = 0) =>
  Array.from({ length: 768 }, (_, i) => (i === axis ? 1 : i === tilt ? amount : 0));

describe.skipIf(!enabled)("similar games", async () => {
  const { db } = await import("@/lib/db/client");
  const { games, similarGames } = await import("@/lib/db/schema");
  const { findSimilar, refreshSimilar } = await import("@/lib/pipeline/similar");

  const genre = `${prefix}-genre`;
  const rows = await db()
    .insert(games)
    .values([
      { slug: `${prefix}-hero`, title: "Hero", genres: [genre], franchises: [`${prefix}-saga`], embedding: vector(700) },
      // Same franchise and genre, nearly the same description vector → best match.
      { slug: `${prefix}-sequel`, title: "Sequel", genres: [genre], franchises: [`${prefix}-saga`], embedding: vector(700, 701, 0.3) },
      // Same genre, unrelated description.
      { slug: `${prefix}-genre-only`, title: "Genre only", genres: [genre], embedding: vector(702) },
      // Nothing in common at all.
      { slug: `${prefix}-stranger`, title: "Stranger", genres: [`${prefix}-other`], embedding: vector(703) },
      // No embedding: description words decide (fallback path).
      {
        slug: `${prefix}-wordy`,
        title: "Wordy",
        genres: [`${prefix}-other`],
        description: "zorblax quintessa vortigaunt marmalade",
      },
      {
        slug: `${prefix}-wordy-twin`,
        title: "Wordy twin",
        genres: [`${prefix}-third`],
        description: "zorblax quintessa vortigaunt marmalade",
      },
    ])
    .returning({ id: games.id, slug: games.slug });
  const id = (suffix: string) => rows.find((r) => r.slug === `${prefix}-${suffix}`)!.id;
  const testIds = new Set(rows.map((r) => r.id));
  const onlyTest = (list: Array<{ id: number; score: number }>) => list.filter((s) => testIds.has(s.id));

  afterAll(async () => {
    await db().delete(games).where(like(games.slug, `${prefix}%`));
  });

  it("ranks by franchise + description vector + genre and drops unrelated games", async () => {
    const similar = onlyTest(await findSimilar(db(), id("hero"), 50));
    expect(similar.map((s) => s.id)).toEqual([id("sequel"), id("genre-only")]);
    expect(similar[0].score).toBeGreaterThan(similar[1].score);
  });

  it("falls back to shared description words when there is no embedding", async () => {
    const similar = onlyTest(await findSimilar(db(), id("wordy"), 50));
    expect(similar.map((s) => s.id)).toContain(id("wordy-twin"));
  });

  it("refreshes neighbours so new games appear on older cards", async () => {
    await refreshSimilar(db(), [id("sequel")]);
    const stored = await db()
      .select()
      .from(similarGames)
      .where(inArray(similarGames.gameId, [id("sequel"), id("hero")]));
    // hero was never passed in, but it is sequel's neighbour → recomputed too.
    expect(stored.some((s) => s.gameId === id("hero") && s.similarGameId === id("sequel"))).toBe(true);
    expect(stored.some((s) => s.gameId === id("sequel") && s.similarGameId === id("hero"))).toBe(true);
  });
});
