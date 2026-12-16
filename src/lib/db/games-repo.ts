import { and, eq, notInArray, sql } from "drizzle-orm";
import type { GameRecord, PlatformRecord } from "@/lib/metacritic/mappers";
import type { Db } from "./client";
import { gamePlatforms, games, type ReviewSummary } from "./schema";

export type StoredGame = {
  id: number;
  embeddingHash: string | null;
  criticReviewsHash: string | null;
  userReviewsHash: string | null;
  criticSummary: ReviewSummary | null;
  userSummary: ReviewSummary | null;
};

/** What processing needs to decide whether summaries / the embedding can be reused. */
export async function findStoredGame(db: Db, slug: string): Promise<StoredGame | null> {
  const [row] = await db
    .select({
      id: games.id,
      embeddingHash: games.embeddingHash,
      criticReviewsHash: games.criticReviewsHash,
      userReviewsHash: games.userReviewsHash,
      criticSummary: games.criticSummary,
      userSummary: games.userSummary,
    })
    .from(games)
    .where(eq(games.slug, slug));
  return row ?? null;
}

export type SummaryUpdate = { summary: ReviewSummary; hash: string };

/** Inserts or refreshes a game and replaces its platform rows. Summaries are only touched when given. */
export async function saveGame(
  db: Db,
  game: GameRecord,
  platforms: PlatformRecord[],
  { critic, user, processedAt }: { critic?: SummaryUpdate; user?: SummaryUpdate; processedAt: Date },
): Promise<number> {
  const values = {
    ...game,
    lastProcessedAt: processedAt,
    ...(critic && { criticSummary: critic.summary, criticReviewsHash: critic.hash }),
    ...(user && { userSummary: user.summary, userReviewsHash: user.hash }),
  };
  const { slug: _slug, ...update } = values;
  const [{ id }] = await db
    .insert(games)
    .values(values)
    .onConflictDoUpdate({ target: games.slug, set: { ...update, updatedAt: new Date() } })
    .returning({ id: games.id });

  const slugs = platforms.map((p) => p.platformSlug);
  const removeGone = db
    .delete(gamePlatforms)
    .where(
      slugs.length
        ? and(eq(gamePlatforms.gameId, id), notInArray(gamePlatforms.platformSlug, slugs))
        : eq(gamePlatforms.gameId, id),
    );
  if (platforms.length === 0) {
    await removeGone;
    return id;
  }
  await db.batch([
    removeGone,
    db
      .insert(gamePlatforms)
      .values(platforms.map((p) => ({ ...p, gameId: id })))
      .onConflictDoUpdate({
        target: [gamePlatforms.gameId, gamePlatforms.platformSlug],
        set: {
          platformName: sql`excluded.platform_name`,
          isLead: sql`excluded.is_lead`,
          releaseDate: sql`excluded.release_date`,
          metascore: sql`excluded.metascore`,
          criticReviewCount: sql`excluded.critic_review_count`,
          userscore: sql`excluded.userscore`,
          userReviewCount: sql`excluded.user_review_count`,
          updatedAt: new Date(),
        },
      }),
  ]);
  return id;
}

export async function saveEmbedding(db: Db, gameId: number, embedding: number[], hash: string): Promise<void> {
  await db.update(games).set({ embedding, embeddingHash: hash }).where(eq(games.id, gameId));
}
