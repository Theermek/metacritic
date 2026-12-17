import { sql, type SQL } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
  vector,
} from "drizzle-orm/pg-core";

export const EMBEDDING_DIMENSIONS = 768;

const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// ---- jsonb payload types -------------------------------------------------

export type ReviewSummary = {
  status: "ok" | "no_reviews";
  summary: string | null;
  likes: string[];
  dislikes: string[];
  reviewsAnalyzed: number;
  model: string | null;
  generatedAt: string;
};

export type GameVideo = {
  title: string | null;
  embedUrl: string | null;
  manifestUrl: string | null;
  thumbnailUrl: string | null;
};

export type LetsPlay = {
  /** ok — conclusion written; not_found — no suitable video; no_transcript — neither captions nor video analysis worked. */
  status: "ok" | "not_found" | "no_transcript" | "error";
  videoId: string | null;
  url: string | null;
  title: string | null;
  channel: string | null;
  views: number | null;
  durationSeconds?: number | null;
  /** What the conclusion is based on: the video's captions, or Gemini watching the video itself. */
  source?: "captions" | "video" | null;
  conclusion: string | null;
  model?: string | null;
  checkedAt: string;
  error?: string;
};

// ---- catalog --------------------------------------------------------------

export const games = pgTable(
  "games",
  {
    id: serial("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    /** Metacritic "game-title" id; slugs are stable, but this helps debugging. */
    metacriticId: bigint("metacritic_id", { mode: "number" }),
    title: text("title").notNull(),
    coverUrl: text("cover_url"),
    developers: text("developers").array().notNull().default(sql`'{}'::text[]`),
    publishers: text("publishers").array().notNull().default(sql`'{}'::text[]`),
    genres: text("genres").array().notNull().default(sql`'{}'::text[]`),
    franchises: text("franchises").array().notNull().default(sql`'{}'::text[]`),
    description: text("description"),
    releaseDate: date("release_date"),
    rating: text("rating"),
    video: jsonb("video").$type<GameVideo>(),
    /** Denormalized max over platforms — drives list sorting without a join. */
    metascore: integer("metascore"),
    userscore: numeric("userscore", { precision: 3, scale: 1, mode: "number" }),
    criticSummary: jsonb("critic_summary").$type<ReviewSummary>(),
    userSummary: jsonb("user_summary").$type<ReviewSummary>(),
    /** Hash of the review set the summaries were built from; unchanged → skip LLM. */
    criticReviewsHash: text("critic_reviews_hash"),
    userReviewsHash: text("user_reviews_hash"),
    letsplay: jsonb("letsplay").$type<LetsPlay>(),
    /** Gemini embedding of the description — the main signal for similar games. */
    embedding: vector("embedding", { dimensions: EMBEDDING_DIMENSIONS }),
    /** Hash of the embedded text + model; unchanged → no re-embedding. */
    embeddingHash: text("embedding_hash"),
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('english', coalesce(title, '')), 'A') || setweight(to_tsvector('english', coalesce(description, '')), 'B')`,
    ),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: updatedAt(),
    lastProcessedAt: timestamp("last_processed_at", { withTimezone: true }),
  },
  (t) => [
    index("games_title_trgm_idx").using("gin", sql`${t.title} gin_trgm_ops`),
    index("games_search_vector_idx").using("gin", t.searchVector),
    index("games_genres_idx").using("gin", t.genres),
    index("games_embedding_idx").using("hnsw", t.embedding.op("vector_cosine_ops")),
    index("games_metascore_idx").on(t.metascore),
    index("games_userscore_idx").on(t.userscore),
    index("games_release_date_idx").on(t.releaseDate),
  ],
);

export const gamePlatforms = pgTable(
  "game_platforms",
  {
    gameId: integer("game_id")
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    platformSlug: text("platform_slug").notNull(),
    platformName: text("platform_name").notNull(),
    isLead: boolean("is_lead").notNull().default(false),
    releaseDate: date("release_date"),
    metascore: integer("metascore"),
    criticReviewCount: integer("critic_review_count"),
    /** NULL = "tbd" (Metacritic reports 0 when there are no ratings). */
    userscore: numeric("userscore", { precision: 3, scale: 1, mode: "number" }),
    userReviewCount: integer("user_review_count"),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.gameId, t.platformSlug] }),
    index("game_platforms_platform_idx").on(t.platformSlug),
    check("game_platforms_metascore_range", sql`${t.metascore} between 0 and 100`),
    check("game_platforms_userscore_range", sql`${t.userscore} between 0 and 10`),
  ],
);

export const similarGames = pgTable(
  "similar_games",
  {
    gameId: integer("game_id")
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    similarGameId: integer("similar_game_id")
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    score: real("score").notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.gameId, t.similarGameId] }),
    check("similar_games_not_self", sql`${t.gameId} <> ${t.similarGameId}`),
  ],
);

// ---- crawler state ----------------------------------------------------------

export const crawlStage = pgEnum("crawl_stage", ["new_releases", "browse"]);

/** Where today's selection stands: new day → start again from New Releases. */
export const dailyCursor = pgTable("daily_cursor", {
  day: date("day").primaryKey(),
  stage: crawlStage("stage").notNull().default("new_releases"),
  browsePage: integer("browse_page").notNull().default(1),
  updatedAt: updatedAt(),
});

export const runTrigger = pgEnum("run_trigger", ["cron", "manual"]);
export const runStatus = pgEnum("run_status", ["running", "succeeded", "partial", "failed"]);

export const crawlRuns = pgTable(
  "crawl_runs",
  {
    id: serial("id").primaryKey(),
    trigger: runTrigger("trigger").notNull(),
    status: runStatus("status").notNull().default("running"),
    day: date("day").notNull(),
    /** Where the selection came from, e.g. "new_releases" or "browse:3". */
    source: text("source"),
    gamesSelected: integer("games_selected").notNull().default(0),
    gamesProcessed: integer("games_processed").notNull().default(0),
    gamesFailed: integer("games_failed").notNull().default(0),
    workflowRunId: text("workflow_run_id"),
    error: text("error"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    // At most one active run: concurrent cron/manual triggers fail on insert.
    uniqueIndex("crawl_runs_single_running_idx").on(t.status).where(sql`${t.status} = 'running'`),
    index("crawl_runs_started_at_idx").on(t.startedAt),
  ],
);

export const jobStatus = pgEnum("job_status", ["queued", "running", "done", "failed"]);
export const jobStep = pgEnum("job_step", ["details", "reviews", "summaries", "letsplay", "similar"]);

export const crawlJobs = pgTable(
  "crawl_jobs",
  {
    id: serial("id").primaryKey(),
    runId: integer("run_id")
      .notNull()
      .references(() => crawlRuns.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    slug: text("slug").notNull(),
    gameId: integer("game_id").references(() => games.id, { onDelete: "set null" }),
    status: jobStatus("status").notNull().default("queued"),
    step: jobStep("step"),
    attempts: integer("attempts").notNull().default(0),
    error: text("error"),
    createdAt: createdAt(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("crawl_jobs_run_slug_idx").on(t.runId, t.slug),
    // "Processed today" lookups during selection.
    index("crawl_jobs_day_slug_idx").on(t.day, t.slug),
    index("crawl_jobs_status_idx").on(t.status),
  ],
);

export type Game = typeof games.$inferSelect;
export type NewGame = typeof games.$inferInsert;
export type GamePlatform = typeof gamePlatforms.$inferSelect;
export type NewGamePlatform = typeof gamePlatforms.$inferInsert;
export type CrawlRun = typeof crawlRuns.$inferSelect;
export type CrawlJob = typeof crawlJobs.$inferSelect;
