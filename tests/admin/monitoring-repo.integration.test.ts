// RUN_DB_TESTS=1 npm test — uses a far-past day and finished runs so it never touches the running-run lock.
import { config } from "dotenv";
import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

config({ path: [".env.local", ".env"], quiet: true });

const enabled = process.env.RUN_DB_TESTS === "1";
const day = "2001-03-04";
const tag = `itest-mon-${Date.now()}`;

describe.skipIf(!enabled)("monitoring repo", async () => {
  const { db } = await import("@/lib/db/client");
  const { crawlJobs, crawlRuns, games } = await import("@/lib/db/schema");
  const { getMonitoringSnapshot, getRecentErrors, getRunJobs } = await import("@/lib/db/monitoring-repo");

  const [game] = await db().insert(games).values({ slug: `${tag}-game`, title: "Monitored Game" }).returning();
  const [run] = await db()
    .insert(crawlRuns)
    .values({ trigger: "manual", status: "partial", day, workflowRunId: "wrun_secret", gamesSelected: 2 })
    .returning();
  const now = new Date();
  await db()
    .insert(crawlJobs)
    .values([
      { runId: run.id, day, slug: `${tag}-game`, gameId: game.id, status: "done", step: "summaries", attempts: 1, startedAt: now, finishedAt: now },
      { runId: run.id, day, slug: `${tag}-broken`, status: "failed", step: "details", attempts: 2, error: "x".repeat(1000), finishedAt: now },
    ]);

  afterAll(async () => {
    await db().delete(crawlRuns).where(eq(crawlRuns.id, run.id));
    await db().delete(games).where(inArray(games.slug, [`${tag}-game`]));
  });

  it("lists a run's jobs with game titles and clipped errors", async () => {
    const jobs = await getRunJobs(db(), run.id);
    expect(jobs.map((j) => [j.slug, j.title, j.status])).toEqual([
      [`${tag}-game`, "Monitored Game", "done"],
      [`${tag}-broken`, null, "failed"],
    ]);
    expect(jobs[1].error!.length).toBeLessThanOrEqual(301);
    expect(typeof jobs[0].startedAt).toBe("string");
  });

  it("collects recent failed jobs", async () => {
    const errors = await getRecentErrors(db(), new Date());
    expect(errors.some((e) => e.runId === run.id && e.slug === `${tag}-broken` && e.step === "details")).toBe(true);
  });

  it("builds a JSON-ready snapshot without internal handles", async () => {
    const snapshot = await getMonitoringSnapshot(db(), day, new Date());
    expect(snapshot.catalog.processedToday).toBe(1);
    expect(snapshot.runs.find((r) => r.id === run.id)).not.toHaveProperty("workflowRunId");
    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot);
  });
});
