// Live check of the Metacritic client: npx tsx scripts/fetch-game.mts <slug> [--json]
import { fetchGame } from "../src/lib/metacritic/api.ts";
import { createMetacriticClient } from "../src/lib/metacritic/client.ts";

const [slug, flag] = process.argv.slice(2);
if (!slug) throw new Error("Usage: fetch-game.mts <slug> [--json]");

let requests = 0;
const client = createMetacriticClient({
  fetch: (input, init) => {
    requests++;
    return fetch(input, init);
  },
  minIntervalMs: 1000,
});

const started = Date.now();
const details = await fetchGame(client, slug);
if (!details) {
  console.log(`${slug}: not found`);
} else if (flag === "--json") {
  console.log(JSON.stringify(details, null, 2));
} else {
  const { game, platforms, criticReviews, userReviews } = details;
  console.log({ ...game, description: game.description?.slice(0, 80) });
  console.table(platforms);
  const bySentiment = (scores: Array<number | null>, hi: number, lo: number) => ({
    positive: scores.filter((s) => s != null && s >= hi).length,
    neutral: scores.filter((s) => s != null && s < hi && s >= lo).length,
    negative: scores.filter((s) => s != null && s < lo).length,
  });
  console.log("critic reviews", criticReviews.length, bySentiment(criticReviews.map((r) => r.score), 75, 50));
  console.log("user reviews", userReviews.length, bySentiment(userReviews.map((r) => r.score), 8, 5));
}
console.log(`${requests} requests in ${((Date.now() - started) / 1000).toFixed(1)}s`);
