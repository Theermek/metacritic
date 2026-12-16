import { isValidSlug } from "@/lib/metacritic/api";
import type { FinderItem } from "@/lib/metacritic/schemas";

export type CrawlStage = "new_releases" | "browse";

export type Cursor = {
  /** "browse" once today's New Releases are all processed. */
  stage: CrawlStage;
  /** Next SEE ALL page to look at (1-based). */
  browsePage: number;
};

export const START_OF_DAY: Cursor = { stage: "new_releases", browsePage: 1 };

export interface CandidateSource {
  newReleases(): Promise<FinderItem[]>;
  browsePage(page: number): Promise<{ items: FinderItem[] }>;
}

export type Candidate = { slug: string; title: string; origin: "new_releases" | `browse:${number}` };

export type Selection = {
  candidates: Candidate[];
  cursor: Cursor;
  /** Human-readable origin for the run log, e.g. "new_releases+browse:2-3". */
  source: string;
};

export interface SelectOptions {
  cursor: Cursor;
  /** Slugs that must not be picked again today. */
  processedToday: ReadonlySet<string>;
  source: CandidateSource;
  limit: number;
  /** Safety valve: SEE ALL pages are long, but a run should never crawl dozens of them. */
  maxBrowsePages?: number;
}

/**
 * Picks the next `limit` games not processed today: New Releases first, then SEE ALL pages starting at
 * the cursor. A page is left only when nothing unprocessed remains on it, so the next run resumes there.
 * Dedup is by slug — SEE ALL order shifts during the day (new releases on top, unstable ties), and the
 * processed set is what keeps that from producing repeats.
 */
export async function selectGames({
  cursor,
  processedToday,
  source,
  limit,
  maxBrowsePages = 5,
}: SelectOptions): Promise<Selection> {
  const taken = new Set(processedToday);
  const candidates: Candidate[] = [];
  const origins: string[] = [];

  const take = (items: FinderItem[], origin: Candidate["origin"]) => {
    for (const item of items) {
      if (candidates.length >= limit) break;
      if (taken.has(item.slug) || !isValidSlug(item.slug)) continue;
      taken.add(item.slug);
      candidates.push({ slug: item.slug, title: item.title, origin });
    }
  };
  const exhausted = (items: FinderItem[]) => items.every((i) => taken.has(i.slug) || !isValidSlug(i.slug));

  // Always look at New Releases: it's one request, and it catches games that got a score during the day.
  const newReleases = await source.newReleases();
  const before = candidates.length;
  take(newReleases, "new_releases");
  if (candidates.length > before) origins.push("new_releases");

  let next: Cursor = { ...cursor };
  if (exhausted(newReleases)) next.stage = "browse";

  const pages: number[] = [];
  if (next.stage === "browse") {
    for (let i = 0; i < maxBrowsePages && candidates.length < limit; i++) {
      const page = next.browsePage;
      const { items } = await source.browsePage(page);
      if (items.length === 0) break; // past the end of the catalog
      const count = candidates.length;
      take(items, `browse:${page}`);
      if (candidates.length > count) pages.push(page);
      if (!exhausted(items)) break; // leftovers here → resume on this page next run
      next = { ...next, browsePage: page + 1 };
    }
  }

  if (pages.length) {
    origins.push(pages.length === 1 ? `browse:${pages[0]}` : `browse:${pages[0]}-${pages[pages.length - 1]}`);
  }

  return { candidates, cursor: next, source: origins.join("+") || "nothing_new" };
}
