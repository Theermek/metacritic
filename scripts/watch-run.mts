// Follow a crawl run from the terminal: npx tsx scripts/watch-run.mts [runId] (default: latest run)
import { config } from "dotenv";
import { neon } from "@neondatabase/serverless";

config({ path: [".env.local", ".env"], quiet: true });
const sql = neon(process.env.DATABASE_URL!);

const arg = process.argv[2];
const [latest] = arg ? [{ id: Number(arg) }] : await sql`select id from crawl_runs order by id desc limit 1`;
if (!latest) throw new Error("No runs yet");
const runId = Number(latest.id);

let last = "";
for (;;) {
  const [run] = await sql`select status, source, games_selected, error from crawl_runs where id = ${runId}`;
  const jobs = await sql`select status, count(*)::int n from crawl_jobs where run_id = ${runId} group by 1 order by 1`;
  const line = `run ${runId} ${run.status} source=${run.source ?? "-"} selected=${run.games_selected} ${jobs
    .map((j) => `${j.status}:${j.n}`)
    .join(" ")}`;
  if (line !== last) console.log(new Date().toISOString().slice(11, 19), line);
  last = line;
  if (run.status !== "running") {
    if (run.error) console.log("run error:", run.error);
    const failed = await sql`select slug, step, error from crawl_jobs where run_id = ${runId} and status = 'failed'`;
    for (const job of failed) console.log(`  failed ${job.slug} [${job.step}]: ${job.error}`);
    break;
  }
  await new Promise((resolve) => setTimeout(resolve, 5000));
}
