// Backfill embeddings and recompute similar games for the whole catalog: npx tsx scripts/refresh-similar.mts
// Also the tool to rerun after tuning weights in src/lib/pipeline/similar.ts.
import { config } from "dotenv";

config({ path: [".env.local", ".env"], quiet: true });
const { db } = await import("../src/lib/db/client.ts");
const { saveEmbedding } = await import("../src/lib/db/games-repo.ts");
const { games } = await import("../src/lib/db/schema.ts");
const { createGeminiEmbedder, embeddingHash, embeddingText } = await import("../src/lib/llm/embeddings.ts");
const { refreshSimilar } = await import("../src/lib/pipeline/similar.ts");

const started = Date.now();
const all = await db()
  .select({ id: games.id, title: games.title, description: games.description, embeddingHash: games.embeddingHash })
  .from(games);

const apiKey = process.env.GEMINI_API_KEY;
if (apiKey) {
  const embedder = createGeminiEmbedder({ apiKey, model: process.env.LLM_MODEL_EMBEDDING ?? "gemini-embedding-2" });
  let embedded = 0;
  for (const game of all) {
    const text = embeddingText(game);
    const hash = embeddingHash(text, embedder.model);
    if (game.embeddingHash === hash) continue;
    await saveEmbedding(db(), game.id, await embedder.embed(text), hash);
    embedded++;
  }
  console.log(`Embedded ${embedded} of ${all.length} games`);
} else {
  console.log("GEMINI_API_KEY not set — skipping embeddings");
}

const { refreshed } = await refreshSimilar(
  db(),
  all.map((g) => g.id),
);
console.log(`Refreshed similar games for ${refreshed} games in ${((Date.now() - started) / 1000).toFixed(1)}s`);
