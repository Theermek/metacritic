import { eq, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { crawlJobs, dailyCursor } from "@/lib/db/schema";
import { START_OF_DAY, type Cursor } from "./selection";

/** A game that keeps failing is given up on for the day instead of eating every run's quota. */
export const MAX_FAILURES_PER_DAY = 2;

export async function loadCursor(db: Db, day: string): Promise<Cursor> {
  const [row] = await db.select().from(dailyCursor).where(eq(dailyCursor.day, day));
  return row ? { stage: row.stage, browsePage: row.browsePage } : { ...START_OF_DAY };
}

export async function saveCursor(db: Db, day: string, cursor: Cursor): Promise<void> {
  await db
    .insert(dailyCursor)
    .values({ day, ...cursor })
    .onConflictDoUpdate({ target: dailyCursor.day, set: { ...cursor, updatedAt: new Date() } });
}

/** Slugs not to pick again today: done, still in flight, or failed too often. */
export async function processedSlugs(db: Db, day: string): Promise<Set<string>> {
  const rows = await db
    .select({ slug: crawlJobs.slug })
    .from(crawlJobs)
    .where(eq(crawlJobs.day, day))
    .groupBy(crawlJobs.slug)
    .having(
      sql`bool_or(${crawlJobs.status} in ('done', 'queued', 'running'))
        or count(*) filter (where ${crawlJobs.status} = 'failed') >= ${MAX_FAILURES_PER_DAY}`,
    );
  return new Set(rows.map((r) => r.slug));
}
