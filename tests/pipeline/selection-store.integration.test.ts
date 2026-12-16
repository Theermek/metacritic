// RUN_DB_TESTS=1 npm test — uses a far-past day so it never collides with real crawler state.
import { config } from "dotenv";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

config({ path: [".env.local", ".env"], quiet: true });

const enabled = process.env.RUN_DB_TESTS === "1";
const day = "1990-01-01";
const otherDay = "1990-01-02";

describe.skipIf(!enabled)("selection store", async () => {
  const { db } = await import("@/lib/db/client");
  const { crawlJobs, crawlRuns, dailyCursor } = await import("@/lib/db/schema");
  const { loadCursor, processedSlugs, saveCursor } = await import("@/lib/pipeline/selection-store");

  afterAll(async () => {
    await db().delete(crawlRuns).where(eq(crawlRuns.day, day)); // cascades to jobs
    await db().delete(crawlRuns).where(eq(crawlRuns.day, otherDay));
    await db().delete(dailyCursor).where(eq(dailyCursor.day, day));
  });

  it("defaults the cursor to the start of the day and upserts it", async () => {
    expect(await loadCursor(db(), day)).toEqual({ stage: "new_releases", browsePage: 1 });
    await saveCursor(db(), day, { stage: "browse", browsePage: 2 });
    await saveCursor(db(), day, { stage: "browse", browsePage: 3 });
    expect(await loadCursor(db(), day)).toEqual({ stage: "browse", browsePage: 3 });
  });

  it("treats done, in-flight and repeatedly failing games as processed", async () => {
    const runs = await db()
      .insert(crawlRuns)
      .values([
        { trigger: "cron", day, status: "succeeded" },
        { trigger: "cron", day, status: "failed" },
        { trigger: "cron", day: otherDay, status: "succeeded" },
      ])
      .returning();
    const [r1, r2, r3] = runs.map((r) => r.id);

    await db()
      .insert(crawlJobs)
      .values([
        { runId: r1, day, slug: "done-game", status: "done" },
        { runId: r1, day, slug: "queued-game", status: "queued" },
        { runId: r1, day, slug: "failed-once", status: "failed" },
        { runId: r1, day, slug: "failed-twice", status: "failed" },
        { runId: r2, day, slug: "failed-twice", status: "failed" },
        { runId: r1, day, slug: "failed-then-done", status: "failed" },
        { runId: r2, day, slug: "failed-then-done", status: "done" },
        { runId: r3, day: otherDay, slug: "yesterday-game", status: "done" },
      ]);

    const processed = await processedSlugs(db(), day);
    expect([...processed].sort()).toEqual(["done-game", "failed-then-done", "failed-twice", "queued-game"]);
  });
});
