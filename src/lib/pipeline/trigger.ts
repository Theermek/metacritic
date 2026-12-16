import { start } from "workflow/api";
import { db } from "@/lib/db/client";
import type { CrawlRun } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { crawlWorkflow } from "@/workflows/crawl";
import { dayInTimeZone } from "./day";
import { activeRun, expireStaleRuns, openRun, updateRun } from "./run-store";

export type TriggerResult =
  | { status: "started"; runId: number; workflowRunId: string; day: string }
  | { status: "busy"; runId: number; startedAt: Date };

/** Starts a crawl unless one is already running. Shared by the cron endpoint and the manual button. */
export async function triggerCrawl(trigger: CrawlRun["trigger"], now = new Date()): Promise<TriggerResult> {
  const database = db();
  const config = env();
  await expireStaleRuns(database, now);

  const day = dayInTimeZone(now, config.APP_TZ);
  const run = await openRun(database, trigger, day);
  if (!run) {
    const current = await activeRun(database);
    return { status: "busy", runId: current?.id ?? 0, startedAt: current?.startedAt ?? now };
  }

  try {
    const workflowRun = await start(crawlWorkflow, [run.id, config.SCRAPER_CONCURRENCY]);
    await updateRun(database, run.id, { workflowRunId: workflowRun.runId });
    return { status: "started", runId: run.id, workflowRunId: workflowRun.runId, day };
  } catch (error) {
    // Release the lock right away instead of waiting for the stale-run timeout.
    await updateRun(database, run.id, {
      status: "failed",
      error: `Failed to start workflow: ${error instanceof Error ? error.message : String(error)}`,
      finishedAt: new Date(),
    });
    throw error;
  }
}
