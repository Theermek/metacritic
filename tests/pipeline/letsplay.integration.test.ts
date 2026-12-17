// RUN_DB_TESTS=1 npm test — YouTube, captions and the LLM are fakes; only the games row is real.
import { config } from "dotenv";
import { eq, like } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import type { LetsPlay } from "@/lib/db/schema";
import type { JsonLlm } from "@/lib/llm/gemini";
import { letsPlayDue } from "@/lib/pipeline/letsplay";
import type { VideoCandidate } from "@/lib/youtube/api";
import type { Transcript } from "@/lib/youtube/transcript";

config({ path: [".env.local", ".env"], quiet: true });

const enabled = process.env.RUN_DB_TESTS === "1";
const tag = `itest-lp-${Date.now()}`;
const NOW = new Date("2026-12-17T12:00:00Z");

const candidate = (id: string, views: number, title = "Attack on Titan 3 Let's Play Part 1"): VideoCandidate => ({
  id,
  url: `https://www.youtube.com/watch?v=${id}`,
  title,
  channel: "Channel",
  views,
  durationSeconds: 3600,
  language: "en",
});

function llm(model: string, behaviour: (video: boolean) => { relevant: boolean; conclusion: string } | Error) {
  const calls: Array<{ video: boolean }> = [];
  const fake: JsonLlm = {
    model,
    async generateJson(request) {
      calls.push({ video: Boolean(request.video) });
      const answer = behaviour(Boolean(request.video));
      if (answer instanceof Error) throw answer;
      return answer as never;
    },
  };
  return { llm: fake, calls };
}

describe("letsPlayDue", () => {
  const at = (status: LetsPlay["status"], daysAgo: number) =>
    ({ status, checkedAt: new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString() }) as LetsPlay;

  it("rechecks by status age", () => {
    expect(letsPlayDue(null, NOW)).toBe(true);
    expect(letsPlayDue(at("ok", 29), NOW)).toBe(false);
    expect(letsPlayDue(at("ok", 31), NOW)).toBe(true);
    expect(letsPlayDue(at("not_found", 3), NOW)).toBe(false);
    expect(letsPlayDue(at("no_transcript", 8), NOW)).toBe(true);
    expect(letsPlayDue(at("error", 1.1), NOW)).toBe(true);
  });
});

describe.skipIf(!enabled)("refreshLetsPlay", async () => {
  const { db } = await import("@/lib/db/client");
  const { games } = await import("@/lib/db/schema");
  const { refreshLetsPlay } = await import("@/lib/pipeline/letsplay");

  let n = 0;
  async function newGame() {
    const [row] = await db()
      .insert(games)
      .values({ slug: `${tag}-${n++}`, title: "Attack on Titan 3" })
      .returning({ id: games.id, title: games.title, letsplay: games.letsplay });
    return row;
  }
  const stored = async (id: number) => (await db().select({ l: games.letsplay }).from(games).where(eq(games.id, id)))[0].l;

  function deps(opts: {
    videos?: VideoCandidate[];
    transcripts?: Record<string, Transcript | null>;
    main?: ReturnType<typeof llm>;
    video?: ReturnType<typeof llm>;
    dailySearches?: number;
  }) {
    const searches: string[] = [];
    const main = opts.main ?? llm("main", () => ({ relevant: true, conclusion: "Автору нравится игра." }));
    return {
      searches,
      main,
      deps: {
        db: db(),
        youtube: {
          async searchVideos(q: string) {
            searches.push(q);
            return opts.videos ?? [];
          },
        },
        transcripts: { fetchTranscript: async (id: string) => opts.transcripts?.[id] ?? null },
        llm: main.llm,
        videoLlm: opts.video?.llm,
        lang: "ru",
        // Far above what the real catalog spends, so the budget test is the only one that hits it.
        dailySearches: opts.dailySearches ?? 10_000,
        videoMinutes: 10,
        now: () => NOW,
      },
    };
  }

  afterAll(async () => {
    await db().delete(games).where(like(games.slug, `${tag}%`));
  });

  it("writes a conclusion from captions of the most viewed matching let's play", async () => {
    const game = await newGame();
    const { deps: d, searches, main } = deps({
      videos: [candidate("AAAAAAAAAA1", 10, "Attack on Titan 2 Let's Play"), candidate("AAAAAAAAAA2", 500), candidate("AAAAAAAAAA3", 900)],
      transcripts: { AAAAAAAAAA3: { text: "great game", language: "en", automatic: true } },
    });

    expect(await refreshLetsPlay(d, game)).toBe("ok");
    expect(searches).toEqual(["Attack on Titan 3 let's play"]);
    expect(main.calls).toEqual([{ video: false }]);
    expect(await stored(game.id)).toMatchObject({
      status: "ok",
      source: "captions",
      videoId: "AAAAAAAAAA3",
      views: 900,
      conclusion: "Автору нравится игра.",
      model: "main",
      checkedAt: NOW.toISOString(),
    });
  });

  it("watches the video without captions: fast model first, then the main one", async () => {
    const game = await newGame();
    const lite = llm("lite", () => new Error("deadline exceeded"));
    const main = llm("main", () => ({ relevant: true, conclusion: "По видео: динамичные бои." }));
    const { deps: d } = deps({ videos: [candidate("AAAAAAAAAA4", 100)], main, video: lite });

    expect(await refreshLetsPlay(d, game)).toBe("ok");
    expect(lite.calls).toEqual([{ video: true }]);
    expect(main.calls).toEqual([{ video: true }]);
    expect(await stored(game.id)).toMatchObject({ status: "ok", source: "video", model: "main" });
  });

  it("skips videos the model flags as another game", async () => {
    const game = await newGame();
    const main = llm("main", (video) => (video ? { relevant: true, conclusion: "Видео." } : { relevant: false, conclusion: "" }));
    const { deps: d } = deps({
      videos: [candidate("AAAAAAAAAA5", 900), candidate("AAAAAAAAAA6", 100)],
      transcripts: { AAAAAAAAAA5: { text: "other game", language: "en", automatic: false } },
      main,
    });
    expect(await refreshLetsPlay(d, game)).toBe("ok");
    // The flagged video is never watched; the next one is.
    expect((await stored(game.id))?.videoId).toBe("AAAAAAAAAA6");
  });

  it("records not_found and no_transcript", async () => {
    const lonely = await newGame();
    expect(await refreshLetsPlay(deps({ videos: [] }).deps, lonely)).toBe("not_found");
    expect(await stored(lonely.id)).toMatchObject({ status: "not_found", videoId: null });

    const broken = await newGame();
    const main = llm("main", () => new Error("boom"));
    expect(await refreshLetsPlay(deps({ videos: [candidate("AAAAAAAAAA7", 1)], main }).deps, broken)).toBe("no_transcript");
    expect((await stored(broken.id))?.error).toContain("boom");
  });

  it("respects freshness and the daily search budget", async () => {
    const game = await newGame();
    const fresh = { ...game, letsplay: { status: "ok", checkedAt: NOW.toISOString() } as LetsPlay };
    const first = deps({});
    expect(await refreshLetsPlay(first.deps, fresh)).toBe("fresh");

    const capped = deps({ dailySearches: 0 });
    expect(await refreshLetsPlay(capped.deps, game)).toBe("budget_exhausted");
    expect([...first.searches, ...capped.searches]).toEqual([]);
  });
});
