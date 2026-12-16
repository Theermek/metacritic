import { describe, expect, it } from "vitest";
import type { FinderItem } from "@/lib/metacritic/schemas";
import { dayInTimeZone } from "@/lib/pipeline/day";
import { selectGames, START_OF_DAY, type CandidateSource, type Cursor } from "@/lib/pipeline/selection";

const item = (slug: string): FinderItem => ({ id: 0, slug, title: slug.toUpperCase() });
const range = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => item(`${prefix}-${i + 1}`));

/** Fake catalog: New Releases list plus SEE ALL pages; records which pages were requested. */
function catalog(newReleases: FinderItem[], pages: FinderItem[][]) {
  const requested: number[] = [];
  const source: CandidateSource = {
    newReleases: async () => newReleases,
    browsePage: async (page) => {
      requested.push(page);
      return { items: pages[page - 1] ?? [] };
    },
  };
  return { source, requested };
}

/** Simulates consecutive hourly runs within one day, marking picked games as processed. */
async function runDay(source: CandidateSource, runs: number, limit = 20) {
  const processed = new Set<string>();
  let cursor: Cursor = { ...START_OF_DAY };
  const results = [];
  for (let i = 0; i < runs; i++) {
    const selection = await selectGames({ cursor, processedToday: processed, source, limit });
    selection.candidates.forEach((c) => processed.add(c.slug));
    cursor = selection.cursor;
    results.push(selection);
  }
  return results;
}

describe("selectGames", () => {
  it("takes the 20 New Releases on the first run of the day", async () => {
    const { source, requested } = catalog(range("nr", 20), [range("b1", 50)]);
    const [first] = await runDay(source, 1);

    expect(first.candidates.map((c) => c.slug)).toEqual(range("nr", 20).map((i) => i.slug));
    expect(first.candidates.every((c) => c.origin === "new_releases")).toBe(true);
    expect(first.source).toBe("new_releases");
    // All New Releases are taken → next run goes straight to SEE ALL.
    expect(first.cursor).toEqual({ stage: "browse", browsePage: 1 });
    expect(requested).toEqual([]);
  });

  it("then walks SEE ALL page by page without repeats", async () => {
    const pages = [range("b1", 50), range("b2", 50), range("b3", 50)];
    const { source } = catalog(range("nr", 20), pages);
    const runs = await runDay(source, 5);

    expect(runs[1].candidates.map((c) => c.slug)).toEqual(pages[0].slice(0, 20).map((i) => i.slug));
    expect(runs[1].cursor).toEqual({ stage: "browse", browsePage: 1 });
    expect(runs[2].source).toBe("browse:1");
    // Run 4 finishes page 1 (10 left) and continues onto page 2.
    expect(runs[3].source).toBe("browse:1-2");
    expect(runs[3].cursor.browsePage).toBe(2);

    const all = runs.flatMap((r) => r.candidates.map((c) => c.slug));
    expect(new Set(all).size).toBe(all.length);
    expect(all).toHaveLength(100);
  });

  it("tops up from SEE ALL when New Releases has fewer than the limit left", async () => {
    const { source } = catalog(range("nr", 20), [range("b1", 50)]);
    const [selection] = await runDay(source, 1, 25);
    expect(selection.candidates).toHaveLength(25);
    expect(selection.candidates.slice(20).map((c) => c.origin)).toEqual(Array(5).fill("browse:1"));
    expect(selection.source).toBe("new_releases+browse:1");
  });

  it("skips games already processed today, wherever they show up", async () => {
    // New Releases overlap with page 1 of SEE ALL — the same games must not come back.
    const nr = range("g", 20);
    const { source } = catalog(nr, [[...nr, ...range("x", 30)]]);
    const runs = await runDay(source, 2);
    expect(runs[1].candidates.map((c) => c.slug)).toEqual(range("x", 20).map((i) => i.slug));
  });

  it("survives pagination shifting when new games appear on top during the day", async () => {
    const page1 = range("a", 50);
    const page2 = range("b", 50);
    const processed = new Set(range("nr", 20).map((i) => i.slug));
    page1.slice(0, 40).forEach((i) => processed.add(i.slug));

    // 5 new releases pushed everything down: the last 5 of page 1 now open page 2.
    const shifted = catalog(range("nr", 20), [
      [...range("new", 5), ...page1.slice(0, 45)],
      [...page1.slice(45), ...page2.slice(0, 45)],
    ]);
    const selection = await selectGames({
      cursor: { stage: "browse", browsePage: 1 },
      processedToday: processed,
      source: shifted.source,
      limit: 20,
    });
    const slugs = selection.candidates.map((c) => c.slug);
    expect(new Set(slugs).size).toBe(20);
    expect(slugs).toEqual(expect.arrayContaining(["new-1", "a-41", "a-50", "b-1"]));
    expect(slugs.some((s) => processed.has(s))).toBe(false);
  });

  it("picks up a game that got a score mid-day even after moving to SEE ALL", async () => {
    const { source } = catalog([item("fresh-hit"), ...range("nr", 19)], [range("b1", 50)]);
    const processed = new Set(range("nr", 19).map((i) => i.slug));
    const selection = await selectGames({
      cursor: { stage: "browse", browsePage: 1 },
      processedToday: processed,
      source,
      limit: 20,
    });
    expect(selection.candidates[0]).toMatchObject({ slug: "fresh-hit", origin: "new_releases" });
    expect(selection.candidates).toHaveLength(20);
  });

  it("starts over from New Releases on a new day", async () => {
    const { source } = catalog(range("nr", 20), [range("b1", 50)]);
    // New day: empty processed set and the default cursor, regardless of yesterday's progress.
    const selection = await selectGames({ cursor: START_OF_DAY, processedToday: new Set(), source, limit: 20 });
    expect(selection.candidates.every((c) => c.origin === "new_releases")).toBe(true);
  });

  it("stops at the end of the catalog and caps pages per run", async () => {
    const tiny = catalog(range("nr", 20), [range("b1", 3)]);
    const [, second] = await runDay(tiny.source, 2);
    expect(second.candidates).toHaveLength(3);
    expect(tiny.requested).toEqual([1, 2]);

    // Every page already processed → bounded by maxBrowsePages, not an endless crawl.
    const pages = Array.from({ length: 20 }, (_, p) => range(`p${p}`, 50));
    const busy = catalog([], pages);
    const processed = new Set(pages.flat().map((i) => i.slug));
    const selection = await selectGames({
      cursor: { stage: "browse", browsePage: 1 },
      processedToday: processed,
      source: busy.source,
      limit: 20,
      maxBrowsePages: 3,
    });
    expect(selection.candidates).toEqual([]);
    expect(busy.requested).toEqual([1, 2, 3]);
    expect(selection.cursor.browsePage).toBe(4);
    expect(selection.source).toBe("nothing_new");
  });

  it("ignores slugs that are unsafe for URL paths", async () => {
    const { source } = catalog([item("../admin"), item("ok-game")], []);
    const selection = await selectGames({ cursor: START_OF_DAY, processedToday: new Set(), source, limit: 20 });
    expect(selection.candidates.map((c) => c.slug)).toEqual(["ok-game"]);
  });
});

describe("dayInTimeZone", () => {
  it("rolls over at local midnight, not UTC", () => {
    const lateUtc = new Date("2026-12-16T22:30:00Z"); // 01:30 on Dec 17 in Moscow (UTC+3)
    expect(dayInTimeZone(lateUtc, "Europe/Moscow")).toBe("2026-12-17");
    expect(dayInTimeZone(lateUtc, "UTC")).toBe("2026-12-16");
    expect(dayInTimeZone(lateUtc, "America/New_York")).toBe("2026-12-16");
  });
});
