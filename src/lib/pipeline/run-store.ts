import { and, eq, inArray, lt, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { crawlJobs, crawlRuns, type CrawlJob, type CrawlRun } from "@/lib/db/schema";
import type { Candidate } from "./selection";

/** A run older than this is assumed dead (crashed function, cancelled workflow) and releases the lock. */
export const STALE_RUN_MINUTES = 45;

/** Marks abandoned runs and their unfinished jobs failed so the single-running lock can't stick forever. */
export async function expireStaleRuns(db: Db, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - STALE_RUN_MINUTES * 60_000);
  const stale = await db
    .update(crawlRuns)
    .set({ status: "failed", finishedAt: now, error: `Timed out after ${STALE_RUN_MINUTES} min` })
    .where(and(eq(crawlRuns.status, "running"), lt(crawlRuns.startedAt, cutoff)))
    .returning({ id: crawlRuns.id });
  if (stale.length > 0) {
    await db
      .update(crawlJobs)
      .set({ status: "failed", finishedAt: now, error: "Run timed out" })
      .where(
        and(
          inArray(
            crawlJobs.runId,
            stale.map((r) => r.id),
          ),
          inArray(crawlJobs.status, ["queued", "running"]),
        ),
      );
  }
  return stale.length;
}

const isUniqueViolation = (error: unknown) => {
  const code = (error as { code?: string; cause?: { code?: string } })?.cause?.code ?? (error as { code?: string })?.code;
  return code === "23505";
};

/** Opens a run, or returns null when another one is already running (enforced by a unique index). */
export async function openRun(db: Db, trigger: CrawlRun["trigger"], day: string): Promise<CrawlRun | null> {
  try {
    const [run] = await db.insert(crawlRuns).values({ trigger, day }).returning();
    return run;
  } catch (error) {
    if (isUniqueViolation(error)) return null;
    throw error;
  }
}

export async function activeRun(db: Db): Promise<CrawlRun | null> {
  const [run] = await db.select().from(crawlRuns).where(eq(crawlRuns.status, "running"));
  return run ?? null;
}

export async function getRun(db: Db, runId: number): Promise<CrawlRun | null> {
  const [run] = await db.select().from(crawlRuns).where(eq(crawlRuns.id, runId));
  return run ?? null;
}

export async function updateRun(db: Db, runId: number, patch: Partial<Omit<CrawlRun, "id">>): Promise<void> {
  await db.update(crawlRuns).set(patch).where(eq(crawlRuns.id, runId));
}

export async function createJobs(
  db: Db,
  run: Pick<CrawlRun, "id" | "day">,
  candidates: Candidate[],
): Promise<Array<Pick<CrawlJob, "id" | "slug">>> {
  if (candidates.length === 0) return [];
  return db
    .insert(crawlJobs)
    .values(candidates.map((c) => ({ runId: run.id, day: run.day, slug: c.slug })))
    .returning({ id: crawlJobs.id, slug: crawlJobs.slug });
}

export async function startJob(db: Db, jobId: number, now = new Date()): Promise<void> {
  await db
    .update(crawlJobs)
    .set({ status: "running", step: "details", startedAt: now, attempts: sql`${crawlJobs.attempts} + 1` })
    .where(eq(crawlJobs.id, jobId));
}

export async function updateJob(db: Db, jobId: number, patch: Partial<Omit<CrawlJob, "id" | "runId">>): Promise<void> {
  await db.update(crawlJobs).set(patch).where(eq(crawlJobs.id, jobId));
}

/** Closes the run with counters derived from its jobs: all ok → succeeded, some failed → partial. */
export async function closeRun(db: Db, runId: number, now = new Date()): Promise<CrawlRun> {
  const [counts] = await db
    .select({
      done: sql<number>`count(*) filter (where ${crawlJobs.status} = 'done')::int`,
      failed: sql<number>`count(*) filter (where ${crawlJobs.status} <> 'done')::int`,
    })
    .from(crawlJobs)
    .where(eq(crawlJobs.runId, runId));
  const done = counts?.done ?? 0;
  const failed = counts?.failed ?? 0;
  const status = failed === 0 ? "succeeded" : done === 0 ? "failed" : "partial";

  const [run] = await db
    .update(crawlRuns)
    .set({ status, gamesProcessed: done, gamesFailed: failed, finishedAt: now })
    .where(eq(crawlRuns.id, runId))
    .returning();
  return run;
}
