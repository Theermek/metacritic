import { MetacriticNotFoundError, type MetacriticClient } from "./client";
import {
  mapCriticReview,
  mapGame,
  mapUserReview,
  type GameRecord,
  type PlatformRecord,
  type Review,
} from "./mappers";
import {
  criticReviewsResponse,
  finderResponse,
  productResponse,
  statsResponse,
  userReviewsResponse,
  type FinderItem,
  type Product,
  type ScoreSummary,
} from "./schemas";

const GAMES_TYPE_ID = 13;
export const NEW_RELEASES_LIMIT = 20;
export const BROWSE_PAGE_SIZE = 50;
/** Hard cap of the critic reviews endpoint. */
const CRITIC_PAGE_LIMIT = 10;

export type Sentiment = "positive" | "neutral" | "negative";
const SENTIMENTS: Sentiment[] = ["positive", "neutral", "negative"];

const SLUG = /^[a-z0-9][a-z0-9-]*$/i;

export const isValidSlug = (slug: string) => SLUG.test(slug);

/** Slugs come from scraped data and are interpolated into URL paths. */
function segment(slug: string): string {
  if (!isValidSlug(slug)) throw new Error(`Invalid slug: ${JSON.stringify(slug)}`);
  return slug;
}

/** "New Releases" carousel on https://www.metacritic.com/game/ — games with a Metascore, newest first. */
export async function fetchNewReleases(client: MetacriticClient, limit = NEW_RELEASES_LIMIT): Promise<FinderItem[]> {
  const res = await client.getJson(
    "/finder/metacritic/web",
    { sortBy: "-releaseDate", metaScoreMin: 1, mcoTypeId: GAMES_TYPE_ID, offset: 0, limit },
    finderResponse,
  );
  return res.data.items;
}

/** https://www.metacritic.com/browse/game/all/all/all-time/new/?page={page} */
export async function fetchBrowsePage(
  client: MetacriticClient,
  page: number,
): Promise<{ items: FinderItem[]; total: number }> {
  if (!Number.isInteger(page) || page < 1) throw new Error(`Invalid page: ${page}`);
  const res = await client.getJson(
    "/finder/metacritic/web",
    {
      sortBy: "-releaseDate",
      productType: "games",
      mcoTypeId: GAMES_TYPE_ID,
      offset: (page - 1) * BROWSE_PAGE_SIZE,
      limit: BROWSE_PAGE_SIZE,
    },
    finderResponse,
  );
  return { items: res.data.items, total: res.data.totalResults };
}

export async function fetchProduct(client: MetacriticClient, slug: string): Promise<Product | null> {
  try {
    const res = await client.getJson(`/games/metacritic/${segment(slug)}/web`, {}, productResponse);
    return res.data.item;
  } catch (error) {
    if (error instanceof MetacriticNotFoundError) return null;
    throw error;
  }
}

const reviewsPath = (kind: "critic" | "user", slug: string, platform: string, suffix = "") =>
  `/reviews/metacritic/${kind}/games/${segment(slug)}/platform/${segment(platform)}${suffix}/web`;

export async function fetchUserStats(client: MetacriticClient, slug: string, platform: string): Promise<ScoreSummary> {
  const res = await client.getJson(reviewsPath("user", slug, platform, "/stats"), {}, statsResponse);
  return res.data.item;
}

export async function fetchCriticReviews(
  client: MetacriticClient,
  slug: string,
  platform: string,
  sentiment: Sentiment | "all" = "all",
  offset = 0,
): Promise<{ reviews: Review[]; total: number }> {
  const res = await client.getJson(
    reviewsPath("critic", slug, platform),
    { offset, limit: CRITIC_PAGE_LIMIT, filterBySentiment: sentiment, sort: "score" },
    criticReviewsResponse,
  );
  return { reviews: res.data.items.flatMap((r) => mapCriticReview(r) ?? []), total: res.data.totalResults };
}

export async function fetchUserReviews(
  client: MetacriticClient,
  slug: string,
  platform: string,
  sentiment: Sentiment | "all" = "all",
  limit = 50,
): Promise<{ reviews: Review[]; total: number }> {
  const res = await client.getJson(
    reviewsPath("user", slug, platform),
    { offset: 0, limit, filterBySentiment: sentiment, sort: "date" },
    userReviewsResponse,
  );
  return { reviews: res.data.items.flatMap((r) => mapUserReview(r) ?? []), total: res.data.totalResults };
}

export type GameDetails = {
  game: GameRecord;
  platforms: PlatformRecord[];
  criticReviews: Review[];
  userReviews: Review[];
};

export interface FetchGameOptions {
  /** Reviews are mostly platform-agnostic; sample only the busiest platforms to save requests. */
  reviewPlatforms?: number;
  userReviewsPerSentiment?: number;
}

const sentimentCount = (s: ScoreSummary | null | undefined, sentiment: Sentiment) =>
  ({ positive: s?.positiveCount, neutral: s?.neutralCount, negative: s?.negativeCount })[sentiment] ?? 0;

const dedupe = (reviews: Review[]) => {
  const seen = new Set<string>();
  return reviews.filter((r) => {
    const key = `${r.kind}|${r.author}|${r.platform}|${r.text.slice(0, 80)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/**
 * Everything we store about one game: product card, per-platform user scores and a sentiment-balanced
 * review sample (one page per non-empty sentiment, so summaries see both praise and complaints).
 * Returns null when the game no longer exists on Metacritic.
 */
export async function fetchGame(
  client: MetacriticClient,
  slug: string,
  { reviewPlatforms = 2, userReviewsPerSentiment = 20 }: FetchGameOptions = {},
): Promise<GameDetails | null> {
  const product = await fetchProduct(client, slug);
  if (!product) return null;

  const productPlatforms = product.platforms ?? [];
  const stats = await Promise.all(
    productPlatforms.map(async (p) => [p.slug, await fetchUserStats(client, product.slug, p.slug)] as const),
  );
  const userStats = new Map(stats);
  const { game, platforms } = mapGame(product, userStats);

  const busiest = productPlatforms
    .map((p) => ({ p, critic: p.criticScoreSummary, user: userStats.get(p.slug) }))
    .filter(({ critic, user }) => (critic?.reviewCount ?? 0) + (user?.reviewCount ?? 0) > 0)
    .sort(
      (a, b) =>
        (b.critic?.reviewCount ?? 0) + (b.user?.reviewCount ?? 0) - (a.critic?.reviewCount ?? 0) - (a.user?.reviewCount ?? 0),
    )
    .slice(0, reviewPlatforms);

  const requests: Array<Promise<{ reviews: Review[] }>> = [];
  for (const { p, critic, user } of busiest) {
    for (const sentiment of SENTIMENTS) {
      if (sentimentCount(critic, sentiment) > 0) {
        requests.push(fetchCriticReviews(client, product.slug, p.slug, sentiment));
      }
      if (sentimentCount(user, sentiment) > 0) {
        requests.push(fetchUserReviews(client, product.slug, p.slug, sentiment, userReviewsPerSentiment));
      }
    }
  }
  const reviews = dedupe((await Promise.all(requests)).flatMap((r) => r.reviews));

  return {
    game,
    platforms,
    criticReviews: reviews.filter((r) => r.kind === "critic"),
    userReviews: reviews.filter((r) => r.kind === "user"),
  };
}
