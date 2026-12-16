// Quick look at catalog contents: npx tsx scripts/db-summary.mts
import { config } from "dotenv";
import { neon } from "@neondatabase/serverless";

config({ path: [".env.local", ".env"], quiet: true });
const sql = neon(process.env.DATABASE_URL!);

console.log(await sql`select count(*)::int games,
  count(*) filter (where critic_summary->>'status' = 'ok')::int critic_ok,
  count(*) filter (where critic_summary->>'status' = 'no_reviews')::int critic_none,
  count(*) filter (where user_summary->>'status' = 'ok')::int user_ok,
  count(*) filter (where video is not null)::int with_video,
  count(*) filter (where cover_url is not null)::int with_cover
  from games`);
console.log(await sql`select (select count(*)::int from game_platforms) platforms, (select count(distinct platform_slug)::int from game_platforms) distinct_platforms`);
console.table(await sql`select slug, metascore m, userscore u, array_length(developers,1) devs, critic_summary->>'reviewsAnalyzed' cr, user_summary->>'reviewsAnalyzed' ur from games order by last_processed_at desc limit 25`);
