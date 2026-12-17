// RUN_DB_TESTS=1 npm test — test games live next to the real catalog, so queries are narrowed to test rows.
import { config } from "dotenv";
import { like } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

config({ path: [".env.local", ".env"], quiet: true });

const enabled = process.env.RUN_DB_TESTS === "1";
// Letters only: the prefix doubles as a search term that matches nothing in the real catalog.
const tag = `zqxcat${Date.now().toString(36).replace(/\d/g, (d) => "abcdefghij"[Number(d)])}`;

describe.skipIf(!enabled)("catalog repo", async () => {
  const { db } = await import("@/lib/db/client");
  const { gamePlatforms, games, similarGames } = await import("@/lib/db/schema");
  const { getGameBySlug, getSimilarGames, listGames } = await import("@/lib/db/catalog-repo");
  const { parseCatalogQuery } = await import("@/lib/catalog/query");

  const platform = `${tag}-console`;
  const rows = await db()
    .insert(games)
    .values([
      { slug: `${tag}-alpha`, title: `${tag} Alpha Quest`, metascore: 70, userscore: 9.1, releaseDate: "2026-01-01" },
      { slug: `${tag}-beta`, title: `${tag} Beta 100% Edition`, metascore: 90, userscore: 5.0, releaseDate: "2026-02-01" },
      { slug: `${tag}-gamma`, title: `${tag} Gamma`, metascore: null, userscore: null, releaseDate: "2026-03-01" },
    ])
    .returning({ id: games.id, slug: games.slug });
  const id = (suffix: string) => rows.find((r) => r.slug === `${tag}-${suffix}`)!.id;
  await db()
    .insert(gamePlatforms)
    .values([
      { gameId: id("alpha"), platformSlug: platform, platformName: "Test Console", metascore: 95, isLead: true },
      { gameId: id("beta"), platformSlug: platform, platformName: "Test Console", metascore: 60 },
    ]);
  await db()
    .insert(similarGames)
    .values([
      { gameId: id("alpha"), similarGameId: id("gamma"), score: 0.3 },
      { gameId: id("alpha"), similarGameId: id("beta"), score: 0.8 },
    ]);

  const list = (params: Record<string, string>) => listGames(db(), parseCatalogQuery({ q: tag, ...params }));
  const slugs = async (params: Record<string, string>) => (await list(params)).items.map((i) => i.slug.replace(`${tag}-`, ""));

  afterAll(async () => {
    await db().delete(games).where(like(games.slug, `${tag}%`));
  });

  it("searches titles case-insensitively by substring", async () => {
    expect((await list({ q: `${tag.toUpperCase()} ALP` })).items.map((i) => i.slug)).toEqual([`${tag}-alpha`]);
    expect((await list({})).total).toBe(3);
  });

  it("treats % in the search as a literal", async () => {
    expect(await slugs({ q: `${tag} Beta 100%` })).toEqual(["beta"]);
  });

  it("sorts by metascore and userscore with unscored games last", async () => {
    expect(await slugs({ sort: "metascore" })).toEqual(["beta", "alpha", "gamma"]);
    expect(await slugs({ sort: "userscore" })).toEqual(["alpha", "beta", "gamma"]);
    expect(await slugs({ sort: "release" })).toEqual(["gamma", "beta", "alpha"]);
  });

  it("filters by platform and sorts by that platform's score", async () => {
    const result = await list({ platform, sort: "metascore" });
    expect(result.items.map((i) => [i.slug.replace(`${tag}-`, ""), i.metascore])).toEqual([
      ["alpha", 95],
      ["beta", 60],
    ]);
    expect(result.items[0].platforms).toEqual([{ slug: platform, name: "Test Console" }]);
  });

  it("paginates past the end with the right total", async () => {
    const result = await list({ page: "2" });
    expect(result.items).toEqual([]);
  });

  it("loads the card and similar games by score", async () => {
    const card = await getGameBySlug(db(), `${tag}-alpha`);
    expect(card?.platforms).toHaveLength(1);
    expect(card).not.toHaveProperty("embedding");
    expect((await getSimilarGames(db(), id("alpha"))).map((s) => s.slug)).toEqual([`${tag}-beta`, `${tag}-gamma`]);
    expect(await getGameBySlug(db(), `${tag}-missing`)).toBeNull();
  });
});
