import { eq, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { similarGames } from "@/lib/db/schema";

export const SIMILAR_LIMIT = 6;
/** Below this a "similar" game is mostly noise (e.g. only a shared platform). */
export const MIN_SIMILARITY = 0.2;

/**
 * Weights of the similarity score (sum = 1). Meaning comes from the description embedding; Metacritic
 * genres are few and broad ("Action Adventure"), so they refine rather than decide.
 */
export const WEIGHTS = { semantic: 0.45, genres: 0.25, franchise: 0.15, developer: 0.1, platforms: 0.05 };
/**
 * gemini-embedding-2 cosine similarity between game descriptions sits in a narrow ~0.55–0.8 band
 * (measured on the catalog), so it is stretched to 0..1 before weighting.
 */
const COSINE_FLOOR = 0.55;
const COSINE_CEIL = 0.8;
/** Fallback for games without an embedding: lexeme Jaccard of descriptions, which rarely exceeds ~0.25. */
const TEXT_SCALE = 4;
const MAX_QUERY_LEXEMES = 64;
/** Nearest neighbours by embedding considered as candidates (HNSW index). */
const VECTOR_CANDIDATES = 50;

export type SimilarGame = { id: number; score: number };

/** Trusted numeric constants are inlined so Postgres doesn't have to infer parameter types in arithmetic. */
const num = (value: number) => sql.raw(String(value));

/**
 * Top similar games for one game, computed in Postgres. Candidates: nearest neighbours by embedding plus
 * anything sharing a genre/developer/franchise or a description word (all index-backed), then scored.
 */
export async function findSimilar(db: Db, gameId: number, limit = SIMILAR_LIMIT): Promise<SimilarGame[]> {
  const result = await db.execute<{ id: number; score: number }>(sql`
    with target as (
      select g.id, g.genres, g.developers, g.franchises, g.search_vector, g.embedding,
        coalesce(array(select p.platform_slug from game_platforms p where p.game_id = g.id), '{}') as platforms,
        tsvector_to_array(g.search_vector) as lexemes,
        to_tsquery('simple', coalesce(nullif(array_to_string(array(
          select quote_literal(l) from unnest((tsvector_to_array(g.search_vector))[1:${num(MAX_QUERY_LEXEMES)}]) l
        ), ' | '), ''), '')) as lexeme_query
      from games g where g.id = ${gameId}
    ),
    nearest as (
      select n.id from games n, target t
      where t.embedding is not null and n.embedding is not null and n.id <> t.id
      order by n.embedding <=> t.embedding
      limit ${num(VECTOR_CANDIDATES)}
    ),
    scored as (
      select c.id,
        ${num(WEIGHTS.semantic)} * case
          when c.embedding is not null and t.embedding is not null then least(1, greatest(0,
            (1 - (c.embedding <=> t.embedding) - ${num(COSINE_FLOOR)}) / ${num(COSINE_CEIL - COSINE_FLOOR)}))
          else least(1, ${num(TEXT_SCALE)} * array_jaccard(tsvector_to_array(c.search_vector), t.lexemes))
        end
        + ${num(WEIGHTS.genres)} * array_jaccard(c.genres, t.genres)
        + ${num(WEIGHTS.franchise)} * (c.franchises && t.franchises)::int
        + ${num(WEIGHTS.developer)} * (c.developers && t.developers)::int
        + ${num(WEIGHTS.platforms)} * array_jaccard(
            coalesce(array(select p.platform_slug from game_platforms p where p.game_id = c.id), '{}'), t.platforms
          ) as score
      from games c, target t
      where c.id <> t.id
        and (c.id in (select id from nearest)
             or c.genres && t.genres or c.developers && t.developers or c.franchises && t.franchises
             or c.search_vector @@ t.lexeme_query)
    )
    select id, score::real as score from scored
    where score >= ${num(MIN_SIMILARITY)}
    order by score desc, id
    limit ${limit}
  `);
  return result.rows.map((r) => ({ id: Number(r.id), score: Number(r.score) }));
}

async function store(db: Db, gameId: number, similar: SimilarGame[]): Promise<void> {
  const remove = db.delete(similarGames).where(eq(similarGames.gameId, gameId));
  if (similar.length === 0) {
    await remove;
    return;
  }
  await db.batch([
    remove,
    db.insert(similarGames).values(similar.map((s) => ({ gameId, similarGameId: s.id, score: s.score }))),
  ]);
}

/**
 * Recomputes similar lists for the given games and for their new neighbours (one hop), so a freshly
 * added game also shows up on the cards of older games it resembles.
 */
export async function refreshSimilar(db: Db, gameIds: number[]): Promise<{ refreshed: number }> {
  const done = new Set<number>();
  const neighbours = new Set<number>();

  for (const id of new Set(gameIds)) {
    const similar = await findSimilar(db, id);
    await store(db, id, similar);
    done.add(id);
    similar.forEach((s) => neighbours.add(s.id));
  }
  for (const id of neighbours) {
    if (done.has(id)) continue;
    await store(db, id, await findSimilar(db, id));
    done.add(id);
  }
  return { refreshed: done.size };
}
