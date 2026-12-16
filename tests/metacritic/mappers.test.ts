import { describe, expect, it } from "vitest";
import { coverUrl, mapCriticReview, mapGame, mapUserReview, safeHttpsUrl, userscoreFrom } from "@/lib/metacritic/mappers";
import { productResponse, statsResponse, type ScoreSummary } from "@/lib/metacritic/schemas";
import { loadFixture } from "../helpers/fixtures";

const product = (name: string) => productResponse.parse(loadFixture(name)).data.item;

describe("mapGame", () => {
  it("maps a multi-platform game", () => {
    const stats = new Map<string, ScoreSummary>([
      ["playstation-5", { score: 6.2, reviewCount: 57, sentiment: "Mixed or average" }],
      ["pc", { score: 7.9, reviewCount: 8, sentiment: "Generally favorable" }],
    ]);
    const { game, platforms } = mapGame(product("metacritic/product-attack-on-titan-3"), stats);

    expect(game).toMatchObject({
      slug: "attack-on-titan-3",
      title: "Attack on Titan 3",
      developers: ["Omega Force"],
      publishers: ["Koei Tecmo Games"],
      genres: ["Action Adventure"],
      franchises: ["Attack on Titan"],
      releaseDate: "2026-12-10",
      coverUrl: "https://www.metacritic.com/a/img/catalog/provider/7/2/7-1791008275.jpg",
      video: null,
      metascore: 73,
      userscore: 6.2,
    });
    expect(game.description).not.toContain("\r");

    expect(platforms.map((p) => p.platformSlug).sort()).toEqual(
      ["nintendo-switch-2", "pc", "playstation-5", "xbox-series-x"].sort(),
    );
    expect(platforms.find((p) => p.platformSlug === "pc")).toMatchObject({ metascore: 82, userscore: 7.9, isLead: false });
    expect(platforms.find((p) => p.platformSlug === "playstation-5")).toMatchObject({ metascore: 73, isLead: true });
    // No stats fetched for this platform → unknown, not zero.
    expect(platforms.find((p) => p.platformSlug === "xbox-series-x")?.userscore).toBeNull();
  });

  it("maps the JW Player video", () => {
    const { game } = mapGame(product("metacritic/product-elden-ring"), new Map());
    expect(game.video?.embedUrl).toBe("https://cdn.jwplayer.com/players/OXExoEAD.html");
    expect(game.video?.manifestUrl).toMatch(/^https:\/\/cdn\.jwplayer\.com\//);
    expect(game.video?.thumbnailUrl).toMatch(/^https:\/\//);
  });

  it("keeps scores empty for an unrated game", () => {
    const { game, platforms } = mapGame(
      product("metacritic/product-unscored"),
      new Map([["pc", { score: 0, reviewCount: 0 }]]),
    );
    expect(game.metascore).toBeNull();
    expect(game.userscore).toBeNull();
    expect(platforms).toEqual([expect.objectContaining({ platformSlug: "pc", metascore: null, userscore: null })]);
  });
});

describe("userscoreFrom", () => {
  it("treats 0 without a sentiment as tbd", () => {
    const tbd = statsResponse.parse(loadFixture("metacritic/user-stats-tbd")).data.item;
    expect(tbd).toMatchObject({ score: 0, reviewCount: 3, positiveCount: 3 });
    expect(userscoreFrom(tbd)).toBeNull();
    expect(userscoreFrom({ score: 0, reviewCount: 0, sentiment: null })).toBeNull();
    expect(userscoreFrom({ score: 0, reviewCount: 120, sentiment: "Overwhelming dislike" })).toBe(0);
    expect(userscoreFrom(undefined)).toBeNull();
  });
});

describe("URL safety", () => {
  it("accepts only https URLs", () => {
    expect(safeHttpsUrl("https://example.com/a")).toBe("https://example.com/a");
    expect(safeHttpsUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpsUrl("http://example.com")).toBeNull();
    expect(safeHttpsUrl("not a url")).toBeNull();
  });

  it("rejects suspicious image bucket paths", () => {
    expect(coverUrl([{ typeName: "cardImage", bucketType: "catalog", bucketPath: "/../../evil" }])).toBeNull();
    expect(coverUrl([{ typeName: "cardImage", bucketType: "catalog", bucketPath: "/a/b c.jpg" }])).toBeNull();
    expect(coverUrl([{ typeName: "mainImage", bucketType: "catalog", bucketPath: "/p/1.jpg" }])).toBe(
      "https://www.metacritic.com/a/img/catalog/p/1.jpg",
    );
  });
});

describe("review mappers", () => {
  it("drops empty quotes and normalizes text", () => {
    expect(mapUserReview({ id: "1", quote: "  \r\n " })).toBeNull();
    expect(mapCriticReview({ quote: "Great.\r\n", score: 90, publicationName: "IGN", url: "ftp://x" })).toEqual({
      kind: "critic",
      platform: null,
      score: 90,
      text: "Great.",
      author: "IGN",
      url: null,
      date: null,
    });
  });
});
