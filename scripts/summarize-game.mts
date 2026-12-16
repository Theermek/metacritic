// Live check of review summaries: npx tsx scripts/summarize-game.mts <slug>
import { config } from "dotenv";
import { createGeminiLlm } from "../src/lib/llm/gemini.ts";
import { hashReviews, summarizeReviews } from "../src/lib/llm/review-summary.ts";
import { fetchGame } from "../src/lib/metacritic/api.ts";
import { createMetacriticClient } from "../src/lib/metacritic/client.ts";

config({ path: [".env.local", ".env"], quiet: true });

const slug = process.argv[2];
if (!slug) throw new Error("Usage: summarize-game.mts <slug>");
const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY is not set");

const details = await fetchGame(createMetacriticClient({ minIntervalMs: 1000 }), slug);
if (!details) throw new Error(`${slug}: not found`);

const llm = createGeminiLlm({ apiKey, model: process.env.LLM_MODEL_SUMMARY ?? "gemini-3.5-flash-lite" });
const lang = process.env.SUMMARY_LANG ?? "ru";

for (const [kind, reviews] of [
  ["critic", details.criticReviews],
  ["user", details.userReviews],
] as const) {
  const started = Date.now();
  const summary = await summarizeReviews(llm, { kind, gameTitle: details.game.title, reviews, lang });
  console.log(`\n== ${kind}: ${reviews.length} reviews, hash ${hashReviews(reviews).slice(0, 12)}, ${Date.now() - started} ms`);
  console.log(JSON.stringify(summary, null, 2));
}
