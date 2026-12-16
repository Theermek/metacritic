import { describe, expect, it } from "vitest";
import { fetchBrowsePage, fetchGame, fetchNewReleases, fetchProduct } from "@/lib/metacritic/api";
import { createMetacriticClient } from "@/lib/metacritic/client";
import { fakeFetch, jsonResponse, loadFixture } from "../helpers/fixtures";

const fx = (name: string) => () => jsonResponse(loadFixture(`metacritic/${name}`));

const routes = (productFixture = "product-attack-on-titan-3") =>
  fakeFetch([
    [/^\/finder\/metacritic\/web$/, (url) => fx(url.searchParams.has("metaScoreMin") ? "finder-new-releases" : "finder-browse-page2")()],
    [/^\/games\/metacritic\/does-not-exist\/web$/, () => jsonResponse(loadFixture("metacritic/product-404"), 404)],
    [/^\/games\/metacritic\/[\w-]+\/web$/, fx(productFixture)],
    [/\/user\/games\/[\w-]+\/platform\/[\w-]+\/stats\/web$/, fx("user-stats-platform")],
    [/\/critic\/games\/[\w-]+\/platform\/[\w-]+\/web$/, fx("critic-reviews-page")],
    [/\/user\/games\/[\w-]+\/platform\/[\w-]+\/web$/, fx("user-reviews-page")],
  ]);

const clientFor = (f: typeof fetch) =>
  createMetacriticClient({ fetch: f, minIntervalMs: 0, sleep: async () => {} });

describe("listing endpoints", () => {
  it("fetches New Releases with a Metascore filter", async () => {
    const f = routes();
    const items = await fetchNewReleases(clientFor(f.fetch));
    expect(items).toHaveLength(20);
    expect(items[0]).toMatchObject({ slug: expect.any(String), title: expect.any(String) });
    expect(f.calls[0].searchParams.get("metaScoreMin")).toBe("1");
    expect(f.calls[0].searchParams.get("sortBy")).toBe("-releaseDate");
  });

  it("maps browse pages to 50-item offsets", async () => {
    const f = routes();
    const { items, total } = await fetchBrowsePage(clientFor(f.fetch), 2);
    expect(items).toHaveLength(50);
    expect(total).toBeGreaterThan(100_000);
    expect(f.calls[0].searchParams.get("offset")).toBe("50");
    expect(f.calls[0].searchParams.get("limit")).toBe("50");
    await expect(fetchBrowsePage(clientFor(f.fetch), 0)).rejects.toThrow(/Invalid page/);
  });
});

describe("fetchProduct", () => {
  it("returns null for a missing game", async () => {
    await expect(fetchProduct(clientFor(routes().fetch), "does-not-exist")).resolves.toBeNull();
  });

  it("refuses slugs that could escape the URL path", async () => {
    const f = routes();
    await expect(fetchProduct(clientFor(f.fetch), "../users/me")).rejects.toThrow(/Invalid slug/);
    await expect(fetchProduct(clientFor(f.fetch), "a?b=1")).rejects.toThrow(/Invalid slug/);
    expect(f.calls).toHaveLength(0);
  });
});

describe("fetchGame", () => {
  it("collects card, per-platform user stats and a sentiment-balanced review sample", async () => {
    const f = routes();
    const details = await fetchGame(clientFor(f.fetch), "attack-on-titan-3");
    expect(details).not.toBeNull();
    const { game, platforms, criticReviews, userReviews } = details!;

    expect(game.slug).toBe("attack-on-titan-3");
    expect(platforms).toHaveLength(4);
    expect(platforms.every((p) => p.userscore === 7.9)).toBe(true);

    const paths = f.calls.map((u) => u.pathname);
    expect(paths.filter((p) => p.endsWith("/stats/web"))).toHaveLength(4);

    const reviewCalls = f.calls.filter((u) => /\/platform\/[\w-]+\/web$/.test(u.pathname));
    // Reviews only from the two busiest platforms.
    expect(new Set(reviewCalls.map((u) => u.pathname.split("/platform/")[1]))).toEqual(
      new Set(["playstation-5/web", "pc/web"]),
    );
    // Critic sentiments with zero reviews (negative here) are not requested.
    const criticSentiments = reviewCalls
      .filter((u) => u.pathname.includes("/critic/"))
      .map((u) => u.searchParams.get("filterBySentiment"));
    expect(criticSentiments).not.toContain("negative");
    expect(criticSentiments).toContain("positive");

    // The fake returns the same page for every request: duplicates must collapse.
    expect(criticReviews.length).toBeGreaterThan(0);
    expect(criticReviews.length).toBeLessThanOrEqual(10);
    expect(new Set(userReviews.map((r) => r.text)).size).toBe(userReviews.length);
    expect(criticReviews.every((r) => r.kind === "critic")).toBe(true);
  });

  it("skips review requests for an unrated game", async () => {
    const f = fakeFetch([
      [/^\/games\//, fx("product-unscored")],
      [/\/stats\/web$/, fx("user-stats-empty")],
    ]);
    const details = await fetchGame(clientFor(f.fetch), "fakutori");
    expect(details?.criticReviews).toEqual([]);
    expect(details?.userReviews).toEqual([]);
    expect(f.calls).toHaveLength(2);
  });

  it("returns null when the game is gone", async () => {
    await expect(fetchGame(clientFor(routes().fetch), "does-not-exist")).resolves.toBeNull();
  });
});
