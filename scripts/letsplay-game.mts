// Live let's play check for one catalog game: npx tsx scripts/letsplay-game.mts <slug> [--force]
// Spends one YouTube search (100 quota units) and a Gemini call; --force ignores the recheck interval.
import { config } from "dotenv";

config({ path: [".env.local", ".env"], quiet: true });
const { eq } = await import("drizzle-orm");
const { games } = await import("../src/lib/db/schema.ts");
const { letsPlayDeps } = await import("../src/lib/pipeline/deps.ts");
const { refreshLetsPlay } = await import("../src/lib/pipeline/letsplay.ts");

const slug = process.argv[2];
if (!slug) throw new Error("Usage: letsplay-game.mts <slug> [--force]");
const deps = letsPlayDeps();
if (!deps) throw new Error("YOUTUBE_API_KEY and GEMINI_API_KEY are required");

const [game] = await deps.db.select({ id: games.id, title: games.title, letsplay: games.letsplay }).from(games).where(eq(games.slug, slug));
if (!game) throw new Error(`Game ${slug} is not in the catalog`);

const started = Date.now();
const outcome = await refreshLetsPlay(deps, { ...game, letsplay: process.argv.includes("--force") ? null : game.letsplay });
const [saved] = await deps.db.select({ letsplay: games.letsplay }).from(games).where(eq(games.id, game.id));
console.log(`${outcome} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
console.log(JSON.stringify(saved.letsplay, null, 2));
