import { z } from "zod";

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v ? v : undefined));

const envSchema = z.object({
  DATABASE_URL: z.url(),
  GEMINI_API_KEY: optionalString,
  YOUTUBE_API_KEY: optionalString,
  CRON_SECRET: z.string().min(16),
  ADMIN_TOKEN: z.string().min(16),
  APP_TZ: z.string().default("Europe/Moscow"),
  SUMMARY_LANG: z.string().default("ru"),
  GAMES_PER_RUN: z.coerce.number().int().positive().default(20),
  SCRAPER_CONCURRENCY: z.coerce.number().int().min(1).max(5).default(2),
  SCRAPER_PROXY_URL: optionalString,
  LLM_MODEL_SUMMARY: z.string().default("gemini-3.5-flash-lite"),
  LLM_MODEL_CONCLUSION: z.string().default("gemini-3.8-flash"),
  LLM_MODEL_EMBEDDING: z.string().default("gemini-embedding-2"),
  /** search.list costs 100 of the 10 000 daily units; leaves headroom for videos.list and manual checks. */
  YOUTUBE_DAILY_SEARCHES: z.coerce.number().int().min(0).max(95).default(80),
  /** How much of a let's play Gemini watches when there are no captions (tokens and latency grow linearly). */
  LETSPLAY_VIDEO_MINUTES: z.coerce.number().int().min(1).max(45).default(10),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment: ${issues}`);
  }
  return result.data;
}

let cached: Env | undefined;

/** Lazily validated so `next build` doesn't require runtime secrets. */
export function env(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
