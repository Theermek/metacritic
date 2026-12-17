import {
  failRun,
  finishRun,
  processJob,
  processLetsPlayJob,
  refreshSimilarForRun,
  selectForRun,
  type JobRef,
} from "@/lib/pipeline/crawl-steps";

async function selectStep(runId: number) {
  "use step";
  return selectForRun(runId);
}

async function processGameStep(job: JobRef) {
  "use step";
  return processJob(job);
}

async function letsPlayStep(job: JobRef & { gameId: number; status: "done" | "failed" }) {
  "use step";
  return processLetsPlayJob(job);
}
// A retry would mean paying for another multi-minute video analysis; failures are recorded and rechecked next day.
letsPlayStep.maxRetries = 1;

async function similarStep(runId: number) {
  "use step";
  return refreshSimilarForRun(runId);
}

async function finishStep(runId: number) {
  "use step";
  return finishRun(runId);
}

async function failStep(runId: number, error: string) {
  "use step";
  await failRun(runId, error);
}

/**
 * One hourly crawl: select games → process them in small parallel batches (game data + summaries, then
 * the let's play) → refresh similar games → close the run.
 * Each game is its own step (own function invocation and retries), so no single call hits a timeout;
 * batches keep Metacritic traffic polite since every step has its own rate limiter.
 */
export async function crawlWorkflow(runId: number, batchSize: number) {
  "use workflow";
  try {
    const jobs = await selectStep(runId);
    for (let i = 0; i < jobs.length; i += batchSize) {
      await Promise.all(
        jobs.slice(i, i + batchSize).map(async (job) => {
          const result = await processGameStep(job);
          if (result.gameId) await letsPlayStep({ ...job, gameId: result.gameId, status: result.status });
        }),
      );
    }
    if (jobs.length > 0) await similarStep(runId);
    return await finishStep(runId);
  } catch (error) {
    await failStep(runId, error instanceof Error ? error.message : String(error));
    throw error;
  }
}
