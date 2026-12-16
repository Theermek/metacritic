// RUN_DB_TESTS=1 npm test — touches the global "one running run" lock, so it bails out if a real run is active.
import { config } from "dotenv";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

config({ path: [".env.local", ".env"], quiet: true });

const enabled = process.env.RUN_DB_TESTS === "1";
const day = "1990-03-01";

describe.skipIf(!enabled)("run store", async () => {
  const { db } = await import("@/lib/db/client");
  const { crawlJobs, crawlRuns } = await import("@/lib/db/schema");
  const store = await import("@/lib/pipeline/run-store");
  const realRunActive = (await store.activeRun(db())) !== null;

  afterAll(async () => {
    await db().delete(crawlRuns).where(eq(crawlRuns.day, day));
  });

  it.skipIf(realRunActive)("locks, expires stale runs and closes with job-derived status", async () => {
    const first = await store.openRun(db(), "cron", day);
    expect(first).not.toBeNull();
    expect(await store.openRun(db(), "manual", day)).toBeNull();

    const jobs = await store.createJobs(db(), first!, [
      { slug: "a", title: "A", origin: "new_releases" },
      { slug: "b", title: "B", origin: "new_releases" },
    ]);
    await store.updateJob(db(), jobs[0].id, { status: "done" });

    // Not stale yet → stays running.
    expect(await store.expireStaleRuns(db())).toBe(0);
    const later = new Date(Date.now() + (store.STALE_RUN_MINUTES + 1) * 60_000);
    expect(await store.expireStaleRuns(db(), later)).toBe(1);

    const [expired] = await db().select().from(crawlRuns).where(eq(crawlRuns.id, first!.id));
    expect(expired).toMatchObject({ status: "failed", error: expect.stringMatching(/Timed out/) });
    const [orphan] = await db().select().from(crawlJobs).where(eq(crawlJobs.id, jobs[1].id));
    expect(orphan.status).toBe("failed");

    // Lock released → a new run can start; one done + one failed job → partial.
    const second = await store.openRun(db(), "manual", day);
    expect(second).not.toBeNull();
    const [ok, bad] = await store.createJobs(db(), second!, [
      { slug: "a", title: "A", origin: "new_releases" },
      { slug: "c", title: "C", origin: "browse:1" },
    ]);
    await store.updateJob(db(), ok.id, { status: "done" });
    await store.updateJob(db(), bad.id, { status: "failed" });
    expect(await store.closeRun(db(), second!.id)).toMatchObject({
      status: "partial",
      gamesProcessed: 1,
      gamesFailed: 1,
    });
  });
});
