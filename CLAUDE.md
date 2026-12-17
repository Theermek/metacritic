# CLAUDE.md

Metacritic games aggregator (test assignment, see TASK.md). Working plan and stage status: PLAN.md — keep it updated as stages complete.

## Stack
Next.js 16 (App Router, `src/`), TypeScript strict, Tailwind 4, Drizzle ORM + Neon Postgres (`@neondatabase/serverless`),
zod, Gemini via `@google/genai` (review summaries), vitest. Hosted on Vercel (Hobby) — hourly trigger comes from GitHub Actions, not Vercel Cron.

## Commands
Node ≥ 22.13 (`nvm use`) — Workflow's local world needs `node:sqlite`.
- `npm run dev` / `npm run build` / `npm run lint` / `npm run typecheck`
- `npm test` — vitest, `tests/**/*.test.ts`; `RUN_DB_TESTS=1 npm test` also runs DB integration tests against `DATABASE_URL`
- `npm run db:generate` → `npm run db:migrate` — Drizzle migrations in `drizzle/` (applied via `scripts/migrate.mts` over HTTP)
- `npx tsx scripts/db-info.mts` — Postgres version, tables, extensions
- `npx tsx scripts/fetch-game.mts <slug> [--json]` — live fetch of one game through the Metacritic client
- `npx tsx scripts/summarize-game.mts <slug>` — live fetch + Gemini review summaries for one game
- `npx tsx scripts/letsplay-game.mts <slug> [--force]` — live YouTube search + let's play conclusion for one game (100 quota units)
- `npx tsx scripts/refresh-similar.mts` — backfill embeddings + recompute similar games (after tuning weights)
- `npx tsx scripts/watch-run.mts [runId]` — follow a crawl run's job statuses; `scripts/db-summary.mts` — catalog stats
- Trigger locally: `POST /api/runs` with `Authorization: Bearer $ADMIN_TOKEN` (or `/api/cron` with `$CRON_SECRET`)

## Pipeline
`/api/cron` | `/api/runs` → `triggerCrawl` (DB lock, stale-run expiry) → `src/workflows/crawl.ts` (`"use workflow"`, thin) →
steps call plain functions in `src/lib/pipeline/crawl-steps.ts` → `processGame` (never throws; errors go to `crawl_jobs.error`) → per game `processLetsPlayJob` (YouTube → captions or Gemini on the video URL) → `refreshSimilar` for the run's games + neighbours.
Keep workflow bodies free of Node APIs/IO — all logic in steps. Workflow docs: `node_modules/workflow/docs/`.

## Conventions
- DB access via `db()` from `src/lib/db/client.ts` (neon-http: no interactive transactions — use `db().batch()`).
- Env access only via `env()` from `src/lib/env.ts` (zod-validated, lazy). New vars → also add to `.env.example`.
- Secrets live in `.env.local` (gitignored) and Vercel env.
- Everything external (Metacritic, YouTube, LLM output) is validated with zod and rendered as plain text — never `dangerouslySetInnerHTML`.
- Metacritic data comes from the backend JSON API — endpoints, field mapping and quirks in `docs/metacritic-api.md`.
- Tests never hit Metacritic/YouTube/Gemini live: use fixtures in `tests/fixtures/`.
- Scraping politely: low concurrency, retries with backoff, browser-like UA.
- LLM calls go through the `JsonLlm` interface (`src/lib/llm/gemini.ts`); tests use a fake. Model names only via env.
- Code and comments in English; UI text and LLM summaries in Russian.
