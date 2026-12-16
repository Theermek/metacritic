CREATE TYPE "public"."crawl_stage" AS ENUM('new_releases', 'browse');--> statement-breakpoint
CREATE TYPE "public"."job_status" AS ENUM('queued', 'running', 'done', 'failed');--> statement-breakpoint
CREATE TYPE "public"."job_step" AS ENUM('details', 'reviews', 'summaries', 'letsplay', 'similar');--> statement-breakpoint
CREATE TYPE "public"."run_status" AS ENUM('running', 'succeeded', 'partial', 'failed');--> statement-breakpoint
CREATE TYPE "public"."run_trigger" AS ENUM('cron', 'manual');--> statement-breakpoint
CREATE TABLE "crawl_jobs" (
	"id" serial PRIMARY KEY NOT NULL,
	"run_id" integer NOT NULL,
	"day" date NOT NULL,
	"slug" text NOT NULL,
	"game_id" integer,
	"status" "job_status" DEFAULT 'queued' NOT NULL,
	"step" "job_step",
	"attempts" integer DEFAULT 0 NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "crawl_runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"trigger" "run_trigger" NOT NULL,
	"status" "run_status" DEFAULT 'running' NOT NULL,
	"day" date NOT NULL,
	"source" text,
	"games_selected" integer DEFAULT 0 NOT NULL,
	"games_processed" integer DEFAULT 0 NOT NULL,
	"games_failed" integer DEFAULT 0 NOT NULL,
	"workflow_run_id" text,
	"error" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "daily_cursor" (
	"day" date PRIMARY KEY NOT NULL,
	"stage" "crawl_stage" DEFAULT 'new_releases' NOT NULL,
	"browse_page" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "game_platforms" (
	"game_id" integer NOT NULL,
	"platform_slug" text NOT NULL,
	"platform_name" text NOT NULL,
	"is_lead" boolean DEFAULT false NOT NULL,
	"release_date" date,
	"metascore" integer,
	"critic_review_count" integer,
	"userscore" numeric(3, 1),
	"user_review_count" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "game_platforms_game_id_platform_slug_pk" PRIMARY KEY("game_id","platform_slug"),
	CONSTRAINT "game_platforms_metascore_range" CHECK ("game_platforms"."metascore" between 0 and 100),
	CONSTRAINT "game_platforms_userscore_range" CHECK ("game_platforms"."userscore" between 0 and 10)
);
--> statement-breakpoint
CREATE TABLE "games" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"metacritic_id" bigint,
	"title" text NOT NULL,
	"cover_url" text,
	"developers" text[] DEFAULT '{}'::text[] NOT NULL,
	"publishers" text[] DEFAULT '{}'::text[] NOT NULL,
	"genres" text[] DEFAULT '{}'::text[] NOT NULL,
	"franchises" text[] DEFAULT '{}'::text[] NOT NULL,
	"description" text,
	"release_date" date,
	"rating" text,
	"video" jsonb,
	"metascore" integer,
	"userscore" numeric(3, 1),
	"critic_summary" jsonb,
	"user_summary" jsonb,
	"critic_reviews_hash" text,
	"user_reviews_hash" text,
	"letsplay" jsonb,
	"search_vector" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english', coalesce(title, '')), 'A') || setweight(to_tsvector('english', coalesce(description, '')), 'B')) STORED,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_processed_at" timestamp with time zone,
	CONSTRAINT "games_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "similar_games" (
	"game_id" integer NOT NULL,
	"similar_game_id" integer NOT NULL,
	"score" real NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "similar_games_game_id_similar_game_id_pk" PRIMARY KEY("game_id","similar_game_id"),
	CONSTRAINT "similar_games_not_self" CHECK ("similar_games"."game_id" <> "similar_games"."similar_game_id")
);
--> statement-breakpoint
ALTER TABLE "crawl_jobs" ADD CONSTRAINT "crawl_jobs_run_id_crawl_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."crawl_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crawl_jobs" ADD CONSTRAINT "crawl_jobs_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_platforms" ADD CONSTRAINT "game_platforms_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "similar_games" ADD CONSTRAINT "similar_games_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "similar_games" ADD CONSTRAINT "similar_games_similar_game_id_games_id_fk" FOREIGN KEY ("similar_game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "crawl_jobs_run_slug_idx" ON "crawl_jobs" USING btree ("run_id","slug");--> statement-breakpoint
CREATE INDEX "crawl_jobs_day_slug_idx" ON "crawl_jobs" USING btree ("day","slug");--> statement-breakpoint
CREATE INDEX "crawl_jobs_status_idx" ON "crawl_jobs" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "crawl_runs_single_running_idx" ON "crawl_runs" USING btree ("status") WHERE "crawl_runs"."status" = 'running';--> statement-breakpoint
CREATE INDEX "crawl_runs_started_at_idx" ON "crawl_runs" USING btree ("started_at");--> statement-breakpoint
CREATE INDEX "game_platforms_platform_idx" ON "game_platforms" USING btree ("platform_slug");--> statement-breakpoint
CREATE INDEX "games_title_trgm_idx" ON "games" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "games_search_vector_idx" ON "games" USING gin ("search_vector");--> statement-breakpoint
CREATE INDEX "games_genres_idx" ON "games" USING gin ("genres");--> statement-breakpoint
CREATE INDEX "games_metascore_idx" ON "games" USING btree ("metascore");--> statement-breakpoint
CREATE INDEX "games_userscore_idx" ON "games" USING btree ("userscore");--> statement-breakpoint
CREATE INDEX "games_release_date_idx" ON "games" USING btree ("release_date");