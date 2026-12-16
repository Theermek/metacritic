// Plain functions behind the workflow steps: testable without the Workflow runtime.
import { and, eq, isNotNull } from "drizzle-orm";
import { crawlJobs } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { fetchBrowsePage, fetchNewReleases } from "@/lib/metacritic/api";
import { pipelineDeps } from "./deps";
import { processGame, type ProcessResult } from "./process-game";
import { closeRun, createJobs, getRun, updateRun } from "./run-store";
import { selectGames } from "./selection";
import { loadCursor, processedSlugs, saveCursor } from "./selection-store";
import { refreshSimilar } from "./similar";

export type JobRef = { id: number; slug: string };

/**
 * Picks this run's games and creates their jobs. Idempotent: a retried step returns the jobs created
 * by the first attempt instead of selecting (and advancing the cursor) twice.
 */
export async function selectForRun(runId: number): Promise<JobRef[]> {
  const { db, client } = pipelineDeps();
  const run = await getRun(db, runId);
  if (!run) throw new Error(`Run ${runId} not found`);

  const existing = await db
    .select({ id: crawlJobs.id, slug: crawlJobs.slug })
    .from(crawlJobs)
    .where(eq(crawlJobs.runId, runId));
  if (existing.length > 0) return existing;

  const [cursor, processedToday] = await Promise.all([loadCursor(db, run.day), processedSlugs(db, run.day)]);
  const selection = await selectGames({
    cursor,
    processedToday,
    limit: env().GAMES_PER_RUN,
    source: {
      newReleases: () => fetchNewReleases(client),
      browsePage: (page) => fetchBrowsePage(client, page),
    },
  });

  const jobs = await createJobs(db, run, selection.candidates);
  await saveCursor(db, run.day, selection.cursor);
  await updateRun(db, runId, { source: selection.source, gamesSelected: jobs.length });
  return jobs;
}

export async function processJob(job: JobRef): Promise<ProcessResult> {
  return processGame(pipelineDeps(), job);
}

/** Similar games for everything this run saved (failed summaries still save the game) plus their neighbours. */
export async function refreshSimilarForRun(runId: number) {
  const { db } = pipelineDeps();
  const rows = await db
    .select({ gameId: crawlJobs.gameId })
    .from(crawlJobs)
    .where(and(eq(crawlJobs.runId, runId), isNotNull(crawlJobs.gameId)));
  return refreshSimilar(
    db,
    rows.map((r) => r.gameId!),
  );
}

export async function finishRun(runId: number) {
  const { db } = pipelineDeps();
  const run = await closeRun(db, runId);
  return { status: run.status, processed: run.gamesProcessed, failed: run.gamesFailed };
}

export async function failRun(runId: number, error: string): Promise<void> {
  const { db } = pipelineDeps();
  await updateRun(db, runId, { status: "failed", error: error.slice(0, 1000), finishedAt: new Date() });
}
