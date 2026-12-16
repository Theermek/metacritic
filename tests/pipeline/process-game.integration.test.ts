// RUN_DB_TESTS=1 npm test — real database, fake Metacritic and LLM. Rows use a unique slug and are removed.
import { config } from "dotenv";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import type { JsonLlm } from "@/lib/llm/gemini";
import { createMetacriticClient } from "@/lib/metacritic/client";
import { fakeFetch, jsonResponse, loadFixture } from "../helpers/fixtures";

config({ path: [".env.local", ".env"], quiet: true });

const enabled = process.env.RUN_DB_TESTS === "1";
const slug = `itest-game-${Date.now()}`;
const day = "1990-02-01";

function metacritic(platforms?: Array<Record<string, unknown>>) {
  const product = loadFixture<{ data: { item: Record<string, unknown> } }>("metacritic/product-attack-on-titan-3");
  product.data.item.slug = slug;
  if (platforms) product.data.item.platforms = platforms;
  const fx = (name: string) => () => jsonResponse(loadFixture(`metacritic/${name}`));
  const { fetch } = fakeFetch([
    [/^\/games\//, () => jsonResponse(product)],
    [/\/stats\/web$/, fx("user-stats-platform")],
    [/\/critic\/games\/.+\/web$/, fx("critic-reviews-page")],
    [/\/user\/games\/.+\/web$/, fx("user-reviews-page")],
  ]);
  return createMetacriticClient({ fetch, minIntervalMs: 0, sleep: async () => {} });
}

function llm({ fail = false } = {}) {
  let calls = 0;
  const fake: JsonLlm = {
    model: "fake",
    async generateJson({ schema }) {
      calls++;
      if (fail) throw new Error("quota exceeded");
      return schema.parse({ summary: "Хорошо.", likes: ["Боевка"], dislikes: ["Камера"] });
    },
  };
  return { llm: fake, calls: () => calls };
}

function embedder() {
  let calls = 0;
  return {
    embedder: {
      model: "fake-embed",
      async embed() {
        calls++;
        return Array.from({ length: 768 }, (_, i) => (i === 0 ? 1 : 0));
      },
    },
    calls: () => calls,
  };
}

describe.skipIf(!enabled)("processGame", async () => {
  const { db } = await import("@/lib/db/client");
  const { crawlJobs, crawlRuns, gamePlatforms, games } = await import("@/lib/db/schema");
  const { processGame } = await import("@/lib/pipeline/process-game");

  // One job per (run, slug), so every processing attempt gets its own run, as in production.
  const newJob = async () => {
    const [run] = await db().insert(crawlRuns).values({ trigger: "manual", day, status: "succeeded" }).returning();
    const [job] = await db().insert(crawlJobs).values({ runId: run.id, day, slug }).returning();
    return job;
  };

  afterAll(async () => {
    await db().delete(games).where(eq(games.slug, slug));
    await db().delete(crawlRuns).where(eq(crawlRuns.day, day));
  });

  it("saves the game, platforms and both summaries", async () => {
    const model = llm();
    const vectors = embedder();
    const job = await newJob();
    const result = await processGame(
      { db: db(), client: metacritic(), llm: model.llm, embedder: vectors.embedder, lang: "ru" },
      job,
    );

    expect(result).toMatchObject({
      status: "done",
      summaries: { critic: "generated", user: "generated" },
      embedding: "generated",
    });
    expect(vectors.calls()).toBe(1);
    expect(model.calls()).toBe(2);

    const [game] = await db().select().from(games).where(eq(games.slug, slug));
    expect(game).toMatchObject({ title: "Attack on Titan 3", developers: ["Omega Force"], metascore: 73 });
    expect(game.criticSummary).toMatchObject({ status: "ok", likes: ["Боевка"] });
    expect(game.criticReviewsHash).toMatch(/^[0-9a-f]{64}$/);
    expect(game.embedding).toHaveLength(768);
    expect(await db().select().from(gamePlatforms).where(eq(gamePlatforms.gameId, game.id))).toHaveLength(4);

    const [row] = await db().select().from(crawlJobs).where(eq(crawlJobs.id, job.id));
    expect(row).toMatchObject({ status: "done", gameId: game.id, attempts: 1, error: null });
  });

  it("reuses summaries when the reviews did not change and drops vanished platforms", async () => {
    const model = llm();
    const vectors = embedder();
    const onePlatform = [
      {
        id: 1500000019,
        name: "PC",
        slug: "pc",
        isLeadPlatform: true,
        criticScoreSummary: { score: 82, reviewCount: 11, positiveCount: 9, neutralCount: 1, negativeCount: 0 },
      },
    ];
    const result = await processGame(
      { db: db(), client: metacritic(onePlatform), llm: model.llm, embedder: vectors.embedder, lang: "ru" },
      await newJob(),
    );

    expect(result.summaries).toEqual({ critic: "reused", user: "reused" });
    expect(result.embedding).toBe("reused");
    expect(model.calls()).toBe(0);
    expect(vectors.calls()).toBe(0);
    const platforms = await db().select().from(gamePlatforms).where(eq(gamePlatforms.gameId, result.gameId!));
    expect(platforms.map((p) => p.platformSlug)).toEqual(["pc"]);
  });

  it("keeps fresh game data but fails the job when summarizing fails", async () => {
    await db().update(games).set({ criticReviewsHash: "stale", title: "Old title" }).where(eq(games.slug, slug));
    const job = await newJob();
    const result = await processGame(
      { db: db(), client: metacritic(), llm: llm({ fail: true }).llm, embedder: null, lang: "ru" },
      job,
    );

    expect(result).toMatchObject({ status: "failed", summaries: { critic: "failed", user: "reused" } });
    const [game] = await db().select().from(games).where(eq(games.slug, slug));
    expect(game.title).toBe("Attack on Titan 3");
    expect(game.criticSummary).toMatchObject({ status: "ok" }); // previous summary kept
    const [row] = await db().select().from(crawlJobs).where(eq(crawlJobs.id, job.id));
    expect(row.error).toMatch(/critic summary: quota exceeded/);
  });
});
