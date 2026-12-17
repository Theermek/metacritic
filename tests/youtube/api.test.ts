import { describe, expect, it } from "vitest";
import {
  createYouTubeApi,
  isLetsPlay,
  matchesGame,
  normalizeTitle,
  parseDuration,
  rankLetsPlays,
  YouTubeError,
} from "@/lib/youtube/api";
import { fakeFetch, jsonResponse, loadFixture } from "../helpers/fixtures";

const API_KEY = "test-youtube-key-123";

function api(routes?: Parameters<typeof fakeFetch>[0]) {
  const fake = fakeFetch(
    routes ?? [
      [/\/search$/, () => jsonResponse(loadFixture("youtube/search"))],
      [/\/videos$/, () => jsonResponse(loadFixture("youtube/videos"))],
    ],
  );
  return { ...fake, api: createYouTubeApi({ apiKey: API_KEY, fetch: fake.fetch }) };
}

describe("parseDuration", () => {
  it("parses ISO 8601 durations", () => {
    expect(parseDuration("PT28M57S")).toBe(1737);
    expect(parseDuration("PT1H2M3S")).toBe(3723);
    expect(parseDuration("P1DT1S")).toBe(86401);
    expect(parseDuration("P0D")).toBeNull();
    expect(parseDuration("garbage")).toBeNull();
  });
});

describe("title matching", () => {
  it("normalizes case, punctuation and diacritics", () => {
    expect(normalizeTitle("Pokémon: Let's Go, Pikachu!")).toBe("pokemon let s go pikachu");
    expect(normalizeTitle("Ёлки & Палки")).toBe("елки and палки");
  });

  it("requires the main title and the game's numbers, and rejects other parts of the series", () => {
    expect(matchesGame("Attack on Titan 3 Let's Play Part 1", "Attack on Titan 3")).toBe(true);
    expect(matchesGame("ATTACK ON TITAN 2 - TRUE ENDING", "Attack on Titan 3")).toBe(false);
    expect(matchesGame("Attack on Titan 2 Gameplay", "Attack on Titan")).toBe(false);
    expect(matchesGame("Attack on Titan Wings of Freedom gameplay", "Attack on Titan")).toBe(true);
    expect(matchesGame("Final Fantasy XVI walkthrough", "Final Fantasy VII")).toBe(false);
    expect(matchesGame("Thief walkthrough part 1", "Thief: The Dark Project Remastered")).toBe(true);
    expect(matchesGame("Attack of the Titans", "Attack on Titan")).toBe(false);
  });

  it("recognizes let's plays in English and Russian and skips trailers / no-commentary runs", () => {
    expect(isLetsPlay("Attack on Titan 3 Let's Play Part 1")).toBe(true);
    expect(isLetsPlay("Lets Play Hela #1")).toBe(true);
    expect(isLetsPlay("ПРОХОЖДЕНИЕ Attack on Titan 3 — Часть 1")).toBe(true);
    expect(isLetsPlay("Attack on Titan 3 - Announce Trailer")).toBe(false);
    expect(isLetsPlay("Full Walkthrough No Commentary")).toBe(false);
    expect(isLetsPlay("Прохождение без комментариев")).toBe(false);
    expect(isLetsPlay("100 Players Simulate Attack on Titan")).toBe(false);
  });
});

describe("YouTube API client", () => {
  it("searches, loads stats and keeps playable videos with a duration", async () => {
    const { api: client, calls } = api();
    const videos = await client.searchVideos("Attack on Titan 3 let's play");

    expect(videos.map((v) => v.id)).toEqual(["AAAAAAAAAA1", "AAAAAAAAAA2", "AAAAAAAAAA3", "AAAAAAAAAA4"]);
    expect(videos[3]).toEqual({
      id: "AAAAAAAAAA4",
      url: "https://www.youtube.com/watch?v=AAAAAAAAAA4",
      title: "Attack on Titan 3 Let's Play Part 1 - THE RUMBLING",
      channel: "Commentator",
      views: 120000,
      durationSeconds: 3723,
      language: "en",
    });
    expect(calls[0].searchParams.get("order")).toBe("viewCount");
    expect(calls[0].searchParams.get("type")).toBe("video");
    // Deduplicated ids, channels skipped.
    expect(calls[1].searchParams.get("id")).toBe("AAAAAAAAAA1,AAAAAAAAAA2,AAAAAAAAAA3,AAAAAAAAAA4,AAAAAAAAAA5");
  });

  it("ranks matching let's plays by views", async () => {
    const videos = await api().api.searchVideos("q");
    expect(rankLetsPlays(videos, "Attack on Titan 3").map((v) => v.id)).toEqual(["AAAAAAAAAA3", "AAAAAAAAAA4"]);
  });

  it("reports quota errors without leaking the API key", async () => {
    const { api: client } = api([
      [/\/search$/, () => jsonResponse({ error: { code: 403, errors: [{ reason: "quotaExceeded" }] } }, 403)],
    ]);
    const error = await client.searchVideos("q").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(YouTubeError);
    expect((error as YouTubeError).quotaExceeded).toBe(true);
    expect((error as Error).message).not.toContain(API_KEY);
  });

  it("skips videos.list when the search found nothing", async () => {
    const { api: client, calls } = api([[/\/search$/, () => jsonResponse({ items: [] })]]);
    expect(await client.searchVideos("q")).toEqual([]);
    expect(calls).toHaveLength(1);
  });
});
