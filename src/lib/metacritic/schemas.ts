// Response shapes of backend.metacritic.com — only the fields we use; unknown keys are stripped.
// See docs/metacritic-api.md for endpoints and quirks.
import { z } from "zod";

const scoreSummary = z.object({
  score: z.number().nullish(),
  reviewCount: z.number().nullish(),
  positiveCount: z.number().nullish(),
  neutralCount: z.number().nullish(),
  negativeCount: z.number().nullish(),
  /** null while the score is "tbd" (too few ratings) — then `score` is 0. */
  sentiment: z.string().nullish(),
});
export type ScoreSummary = z.infer<typeof scoreSummary>;

const named = z.object({ name: z.string() });

export const finderItem = z.object({
  id: z.number(),
  slug: z.string(),
  title: z.string(),
  releaseDate: z.string().nullish(),
});
export type FinderItem = z.infer<typeof finderItem>;

export const finderResponse = z.object({
  data: z.object({ totalResults: z.number(), items: z.array(finderItem) }),
});

const image = z.object({
  typeName: z.string().nullish(),
  bucketType: z.string().nullish(),
  bucketPath: z.string().nullish(),
});

const productPlatform = z.object({
  name: z.string(),
  slug: z.string(),
  isLeadPlatform: z.boolean().nullish(),
  releaseDate: z.string().nullish(),
  criticScoreSummary: scoreSummary.nullish(),
});
export type ProductPlatform = z.infer<typeof productPlatform>;

const video = z.object({
  title: z.string().nullish(),
  embedUrl: z.string().nullish(),
  manifestUrl: z.string().nullish(),
  posterImages: z.array(z.object({ url: z.string().nullish(), width: z.number().nullish() })).nullish(),
});

export const product = z.object({
  id: z.number(),
  slug: z.string(),
  title: z.string(),
  description: z.string().nullish(),
  releaseDate: z.string().nullish(),
  rating: z.string().nullish(),
  genres: z.array(named).nullish(),
  images: z.array(image).nullish(),
  platforms: z.array(productPlatform).nullish(),
  criticScoreSummary: scoreSummary.nullish(),
  production: z
    .object({ companies: z.array(z.object({ name: z.string(), typeName: z.string().nullish() })).nullish() })
    .nullish(),
  gameTaxonomy: z.object({ franchises: z.array(named).nullish() }).nullish(),
  video: video.nullish(),
});
export type Product = z.infer<typeof product>;

export const productResponse = z.object({ data: z.object({ item: product }) });

export const statsResponse = z.object({ data: z.object({ item: scoreSummary }) });

export const criticReview = z.object({
  quote: z.string().nullish(),
  score: z.number().nullish(),
  publicationName: z.string().nullish(),
  url: z.string().nullish(),
  date: z.string().nullish(),
  platform: z.string().nullish(),
});
export type CriticReview = z.infer<typeof criticReview>;

export const userReview = z.object({
  id: z.string(),
  quote: z.string().nullish(),
  score: z.number().nullish(),
  author: z.string().nullish(),
  date: z.string().nullish(),
  spoiler: z.boolean().nullish(),
  platform: z.string().nullish(),
});
export type UserReview = z.infer<typeof userReview>;

export const criticReviewsResponse = z.object({
  data: z.object({ totalResults: z.number(), items: z.array(criticReview) }),
});

export const userReviewsResponse = z.object({
  data: z.object({ totalResults: z.number(), items: z.array(userReview) }),
});
