import type { GameVideo, NewGame, NewGamePlatform } from "@/lib/db/schema";
import type { CriticReview, Product, ScoreSummary, UserReview } from "./schemas";

export const IMAGE_BASE = "https://www.metacritic.com/a/img";

export type GameRecord = Pick<
  NewGame,
  | "slug"
  | "metacriticId"
  | "title"
  | "coverUrl"
  | "developers"
  | "publishers"
  | "genres"
  | "franchises"
  | "description"
  | "releaseDate"
  | "rating"
  | "video"
  | "metascore"
  | "userscore"
>;

export type PlatformRecord = Omit<NewGamePlatform, "gameId" | "updatedAt">;

export type Review = {
  kind: "critic" | "user";
  platform: string | null;
  score: number | null;
  text: string;
  /** Publication name for critics, username for users. */
  author: string | null;
  url: string | null;
  date: string | null;
};

export function cleanText(value: string | null | undefined): string | null {
  const text = value
    ?.replace(/\r\n?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text ? text : null;
}

/** Only absolute https URLs survive — scraped values end up in href/src attributes. */
export function safeHttpsUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

const BUCKET_PATH = /^\/[\w./-]+$/;

export function coverUrl(images: Product["images"]): string | null {
  const byType = (type: string) => images?.find((i) => i.typeName === type && i.bucketPath);
  const image = byType("cardImage") ?? byType("mainImage");
  if (!image?.bucketPath || !BUCKET_PATH.test(image.bucketPath) || image.bucketPath.includes("..")) return null;
  return `${IMAGE_BASE}/${image.bucketType ?? "catalog"}${image.bucketPath}`;
}

export function mapVideo(video: Product["video"]): GameVideo | null {
  if (!video) return null;
  const embedUrl = safeHttpsUrl(video.embedUrl);
  const manifestUrl = safeHttpsUrl(video.manifestUrl);
  if (!embedUrl && !manifestUrl) return null;
  const poster = [...(video.posterImages ?? [])].sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0];
  return {
    title: cleanText(video.title),
    embedUrl,
    manifestUrl,
    thumbnailUrl: safeHttpsUrl(poster?.url),
  };
}

/**
 * Metacritic reports `score: 0` while the score is "tbd" (no or too few ratings — even 3 positive ones).
 * `sentiment` is only set once a real score exists, so it tells tbd apart from a genuine 0.
 */
export function userscoreFrom(summary: ScoreSummary | undefined): number | null {
  if (!summary?.reviewCount || summary.score == null || !summary.sentiment) return null;
  return summary.score;
}

function companies(product: Product, type: "Developer" | "Publisher"): string[] {
  const names = product.production?.companies?.filter((c) => c.typeName === type).map((c) => c.name.trim()) ?? [];
  return [...new Set(names.filter(Boolean))];
}

const maxOf = (values: Array<number | null | undefined>) => {
  const present = values.filter((v): v is number => v != null);
  return present.length ? Math.max(...present) : null;
};

/**
 * @param userStats user score summary per platform slug (separate endpoint — the product has critic scores only)
 */
export function mapGame(
  product: Product,
  userStats: Map<string, ScoreSummary>,
): { game: GameRecord; platforms: PlatformRecord[] } {
  const platforms: PlatformRecord[] = (product.platforms ?? []).map((p) => ({
    platformSlug: p.slug,
    platformName: p.name,
    isLead: p.isLeadPlatform ?? false,
    releaseDate: p.releaseDate ?? null,
    metascore: p.criticScoreSummary?.score ?? null,
    criticReviewCount: p.criticScoreSummary?.reviewCount ?? null,
    userscore: userscoreFrom(userStats.get(p.slug)),
    userReviewCount: userStats.get(p.slug)?.reviewCount ?? null,
  }));
  const lead = platforms.find((p) => p.isLead);

  return {
    game: {
      slug: product.slug,
      metacriticId: product.id,
      title: product.title.trim(),
      coverUrl: coverUrl(product.images),
      developers: companies(product, "Developer"),
      publishers: companies(product, "Publisher"),
      genres: [...new Set(product.genres?.map((g) => g.name) ?? [])],
      franchises: [...new Set(product.gameTaxonomy?.franchises?.map((f) => f.name) ?? [])],
      description: cleanText(product.description),
      releaseDate: product.releaseDate ?? null,
      rating: product.rating ?? null,
      video: mapVideo(product.video),
      // Same headline numbers Metacritic shows: the lead platform, falling back to the best one.
      metascore: product.criticScoreSummary?.score ?? maxOf(platforms.map((p) => p.metascore)),
      userscore: lead?.userscore ?? maxOf(platforms.map((p) => p.userscore)),
    },
    platforms,
  };
}

export function mapCriticReview(review: CriticReview): Review | null {
  const text = cleanText(review.quote);
  if (!text) return null;
  return {
    kind: "critic",
    platform: review.platform ?? null,
    score: review.score ?? null,
    text,
    author: cleanText(review.publicationName),
    url: safeHttpsUrl(review.url),
    date: review.date ?? null,
  };
}

export function mapUserReview(review: UserReview): Review | null {
  const text = cleanText(review.quote);
  if (!text) return null;
  return {
    kind: "user",
    platform: review.platform ?? null,
    score: review.score ?? null,
    text,
    author: cleanText(review.author),
    url: null,
    date: review.date ?? null,
  };
}
