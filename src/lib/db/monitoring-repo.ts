// Read side of crawl monitoring (/admin). Everything is returned JSON-ready (ISO strings) because the
// same snapshot is rendered on the server and then polled by the client.
import { and, desc, eq, gte, sql } from "drizzle-orm";
import type { Db } from "./client";
import { crawlJobs, crawlRuns, games, type CrawlRun } from "./schema";

const RECENT_RUNS = 15;
const RECENT_ERRORS = 20;
const ERRORS_WINDOW_HOURS = 24;
const MAX_ERROR_LENGTH = 300;

const iso = (value: Date | null) => value?.toISOString() ?? null;
const clip = (value: string | null) => (value && value.length > MAX_ERROR_LENGTH ? `${value.slice(0, MAX_ERROR_LENGTH)}…` : value);

export type RunView = Omit<CrawlRun, "startedAt" | "finishedAt" | "workflowRunId"> & {
  startedAt: string;
  finishedAt: string | null;
};

export type JobView = {
  id: number;
  slug: string;
  title: string | null;
  status: "queued" | "running" | "done" | "failed";
  step: string | null;
  attempts: number;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
};

export type ErrorView = { runId: number; slug: string; title: string | null; step: string | null; error: string; at: string };

export type MonitoringSnapshot = {
  serverTime: string;
  /** The running run, otherwise the latest one. */
  current: (RunView & { jobs: JobView[] }) | null;
  runs: RunView[];
  errors: ErrorView[];
  catalog: { games: number; processedToday: number };
};

// workflowRunId is an internal handle; it is not needed in the UI.
const toRunView = ({ workflowRunId: _workflowRunId, startedAt, finishedAt, error, ...run }: CrawlRun): RunView => ({
  ...run,
  error: clip(error),
  startedAt: startedAt.toISOString(),
  finishedAt: iso(finishedAt),
});

export async function getRunJobs(db: Db, runId: number): Promise<JobView[]> {
  const rows = await db
    .select({
      id: crawlJobs.id,
      slug: crawlJobs.slug,
      title: games.title,
      status: crawlJobs.status,
      step: crawlJobs.step,
      attempts: crawlJobs.attempts,
      error: crawlJobs.error,
      startedAt: crawlJobs.startedAt,
      finishedAt: crawlJobs.finishedAt,
    })
    .from(crawlJobs)
    .leftJoin(games, eq(games.id, crawlJobs.gameId))
    .where(eq(crawlJobs.runId, runId))
    .orderBy(crawlJobs.id);
  return rows.map((r) => ({ ...r, error: clip(r.error), startedAt: iso(r.startedAt), finishedAt: iso(r.finishedAt) }));
}

export async function getRecentErrors(db: Db, now: Date): Promise<ErrorView[]> {
  const since = new Date(now.getTime() - ERRORS_WINDOW_HOURS * 3600_000);
  const rows = await db
    .select({
      runId: crawlJobs.runId,
      slug: crawlJobs.slug,
      title: games.title,
      step: crawlJobs.step,
      error: crawlJobs.error,
      at: sql<Date>`coalesce(${crawlJobs.finishedAt}, ${crawlJobs.createdAt})`.mapWith(crawlJobs.createdAt),
    })
    .from(crawlJobs)
    .leftJoin(games, eq(games.id, crawlJobs.gameId))
    .where(and(eq(crawlJobs.status, "failed"), gte(crawlJobs.createdAt, since)))
    .orderBy(desc(crawlJobs.id))
    .limit(RECENT_ERRORS);
  return rows.map((r) => ({ ...r, error: clip(r.error) ?? "Неизвестная ошибка", at: r.at.toISOString() }));
}

export async function getMonitoringSnapshot(db: Db, day: string, now = new Date()): Promise<MonitoringSnapshot> {
  const [runs, errors, [catalog]] = await Promise.all([
    db.select().from(crawlRuns).orderBy(desc(crawlRuns.id)).limit(RECENT_RUNS),
    getRecentErrors(db, now),
    db
      .select({
        games: sql<number>`(select count(*)::int from ${games})`,
        processedToday: sql<number>`count(distinct ${crawlJobs.slug})::int`,
      })
      .from(crawlJobs)
      .where(and(eq(crawlJobs.day, day), eq(crawlJobs.status, "done"))),
  ]);

  const current = runs.find((r) => r.status === "running") ?? runs[0] ?? null;
  return {
    serverTime: now.toISOString(),
    current: current ? { ...toRunView(current), jobs: await getRunJobs(db, current.id) } : null,
    runs: runs.map(toRunView),
    errors,
    catalog: { games: catalog?.games ?? 0, processedToday: catalog?.processedToday ?? 0 },
  };
}
