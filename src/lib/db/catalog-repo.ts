// Read side of the catalog: list with search/filter/sort, game card, similar games.
import { asc, desc, eq, getTableColumns, sql, type SQL } from "drizzle-orm";
import { PAGE_SIZE, type CatalogQuery } from "@/lib/catalog/query";
import type { Db } from "./client";
import { gamePlatforms, games, similarGames } from "./schema";

export type PlatformRef = { slug: string; name: string };

export type GameListItem = {
  slug: string;
  title: string;
  coverUrl: string | null;
  releaseDate: string | null;
  /** Scores of the filtered platform when a platform filter is set, otherwise the headline scores. */
  metascore: number | null;
  userscore: number | null;
  platforms: PlatformRef[];
};

/** `%`, `_` and `\` in user input are literals, not ILIKE wildcards. */
export const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

function orderBy(query: CatalogQuery, metascore: SQL, userscore: SQL): SQL {
  const tail = sql`g.release_date desc nulls last, g.id desc`;
  switch (query.sort) {
    case "metascore":
      return sql`${metascore} desc nulls last, ${userscore} desc nulls last, ${tail}`;
    case "userscore":
      return sql`${userscore} desc nulls last, ${metascore} desc nulls last, ${tail}`;
    case "release":
      return tail;
    case "title":
      return sql`g.title asc, g.id`;
    case null:
      return query.q
        ? sql`(lower(g.title) = lower(${query.q})) desc, similarity(g.title, ${query.q}) desc, ${metascore} desc nulls last, ${tail}`
        : sql`${metascore} desc nulls last, ${tail}`;
  }
}

export async function listGames(db: Db, query: CatalogQuery): Promise<{ items: GameListItem[]; total: number }> {
  const metascore = query.platform ? sql`fp.metascore` : sql`g.metascore`;
  const userscore = query.platform ? sql`fp.userscore` : sql`g.userscore`;
  const platformJoin = query.platform
    ? sql`join game_platforms fp on fp.game_id = g.id and fp.platform_slug = ${query.platform}`
    : sql``;
  // Title substring (trigram index) or a word anywhere in title/description (tsvector index).
  const search = query.q
    ? sql`and (g.title ilike ${`%${escapeLike(query.q)}%`}
               or g.search_vector @@ websearch_to_tsquery('simple', ${query.q}))`
    : sql``;

  const result = await db.execute<{
    slug: string;
    title: string;
    cover_url: string | null;
    release_date: string | null;
    metascore: number | null;
    userscore: string | number | null;
    platforms: PlatformRef[];
    total: string | number;
  }>(sql`
    select g.slug, g.title, g.cover_url, g.release_date::text as release_date,
      ${metascore} as metascore, ${userscore} as userscore,
      coalesce((
        select jsonb_agg(jsonb_build_object('slug', p.platform_slug, 'name', p.platform_name)
                         order by p.is_lead desc, p.platform_name)
        from game_platforms p where p.game_id = g.id
      ), '[]'::jsonb) as platforms,
      count(*) over () as total
    from games g ${platformJoin}
    where true ${search}
    order by ${orderBy(query, metascore, userscore)}
    limit ${PAGE_SIZE} offset ${(query.page - 1) * PAGE_SIZE}
  `);

  return {
    total: Number(result.rows[0]?.total ?? 0),
    items: result.rows.map((r) => ({
      slug: r.slug,
      title: r.title,
      coverUrl: r.cover_url,
      releaseDate: r.release_date,
      metascore: r.metascore == null ? null : Number(r.metascore),
      userscore: r.userscore == null ? null : Number(r.userscore),
      platforms: r.platforms,
    })),
  };
}

export async function listPlatforms(db: Db): Promise<Array<PlatformRef & { count: number }>> {
  return db
    .select({
      slug: gamePlatforms.platformSlug,
      name: sql<string>`min(${gamePlatforms.platformName})`,
      count: sql<number>`count(*)::int`,
    })
    .from(gamePlatforms)
    .groupBy(gamePlatforms.platformSlug)
    .orderBy(desc(sql`count(*)`), asc(gamePlatforms.platformSlug));
}

// The card never needs the embedding vector or the search vector.
const { embedding: _embedding, searchVector: _searchVector, ...cardColumns } = getTableColumns(games);

export async function getGameBySlug(db: Db, slug: string) {
  const [game] = await db.select(cardColumns).from(games).where(eq(games.slug, slug));
  if (!game) return null;
  const platforms = await db
    .select()
    .from(gamePlatforms)
    .where(eq(gamePlatforms.gameId, game.id))
    .orderBy(desc(gamePlatforms.isLead), asc(gamePlatforms.platformName));
  return { ...game, platforms };
}

export type GameCard = NonNullable<Awaited<ReturnType<typeof getGameBySlug>>>;

export async function getSimilarGames(db: Db, gameId: number) {
  return db
    .select({
      slug: games.slug,
      title: games.title,
      coverUrl: games.coverUrl,
      metascore: games.metascore,
      userscore: games.userscore,
      score: similarGames.score,
    })
    .from(similarGames)
    .innerJoin(games, eq(games.id, similarGames.similarGameId))
    .where(eq(similarGames.gameId, gameId))
    .orderBy(desc(similarGames.score), asc(games.id));
}
