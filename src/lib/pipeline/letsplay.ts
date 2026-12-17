import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { games, type LetsPlay } from "@/lib/db/schema";
import type { JsonLlm } from "@/lib/llm/gemini";
import { concludeLetsPlay } from "@/lib/llm/letsplay-conclusion";
import { letsPlayQuery, rankLetsPlays, type VideoCandidate, type YouTubeApi } from "@/lib/youtube/api";
import type { TranscriptSource } from "@/lib/youtube/transcript";

export type LetsPlayDeps = {
  db: Db;
  youtube: YouTubeApi;
  transcripts: TranscriptSource;
  /** Writes conclusions from captions; second choice for watching a video. */
  llm: JsonLlm;
  /**
   * Fast model tried first on videos: in practice the bigger model on a YouTube URL swings from a minute
   * to deadline errors, while the lite one answers in seconds.
   */
  videoLlm?: JsonLlm;
  lang: string;
  /** search.list calls allowed per rolling 24 h (each costs 100 of 10 000 quota units). */
  dailySearches: number;
  videoMinutes: number;
  now?: () => Date;
};

export type LetsPlayOutcome = "fresh" | "budget_exhausted" | LetsPlay["status"];

/** Videos whose captions we try before falling back to Gemini watching the top one. */
const CANDIDATES = 3;
/** Per model attempt on a video; two attempts stay inside the 300 s function limit. */
const VIDEO_TIMEOUT_MS = 110_000;
const DAY_MS = 86_400_000;
/** How long a result stays valid before the next check. */
const RECHECK_AFTER_MS: Record<LetsPlay["status"], number> = {
  ok: 30 * DAY_MS,
  not_found: 7 * DAY_MS,
  no_transcript: 7 * DAY_MS,
  error: DAY_MS,
};

export function letsPlayDue(current: LetsPlay | null, now: Date): boolean {
  if (!current) return true;
  const checkedAt = Date.parse(current.checkedAt);
  return Number.isNaN(checkedAt) || now.getTime() - checkedAt >= RECHECK_AFTER_MS[current.status];
}

/** Every stored check made exactly one search, so the rolling count of checks is the quota spent. */
export async function searchesInLastDay(db: Db, now: Date): Promise<number> {
  const since = new Date(now.getTime() - DAY_MS).toISOString();
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(games)
    .where(and(isNotNull(games.letsplay), sql`(${games.letsplay}->>'checkedAt')::timestamptz > ${since}::timestamptz`));
  return row?.n ?? 0;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300);

const videoFields = (c: VideoCandidate) => ({
  videoId: c.id,
  url: c.url,
  title: c.title,
  channel: c.channel,
  views: c.views,
  durationSeconds: c.durationSeconds,
});

const empty = { videoId: null, url: null, title: null, channel: null, views: null, conclusion: null } as const;

/**
 * Finds the most viewed let's play and writes a conclusion: from captions when YouTube gives them,
 * otherwise Gemini watches the first minutes of the top video. Never throws — problems end up in
 * `games.letsplay` with a status and are retried later.
 */
export async function refreshLetsPlay(
  deps: LetsPlayDeps,
  game: { id: number; title: string; letsplay: LetsPlay | null },
): Promise<LetsPlayOutcome> {
  const now = deps.now?.() ?? new Date();
  if (!letsPlayDue(game.letsplay, now)) return "fresh";
  if ((await searchesInLastDay(deps.db, now)) >= deps.dailySearches) return "budget_exhausted";

  const save = async (letsplay: Omit<LetsPlay, "checkedAt">) => {
    await deps.db
      .update(games)
      .set({ letsplay: { ...letsplay, checkedAt: now.toISOString() } })
      .where(eq(games.id, game.id));
    return letsplay.status;
  };

  let candidates: VideoCandidate[];
  try {
    candidates = rankLetsPlays(await deps.youtube.searchVideos(letsPlayQuery(game.title)), game.title).slice(0, CANDIDATES);
  } catch (error) {
    return save({ ...empty, status: "error", error: `search: ${message(error)}` });
  }
  if (candidates.length === 0) return save({ ...empty, status: "not_found" });

  const errors: string[] = [];
  const irrelevant = new Set<string>();
  for (const candidate of candidates) {
    const transcript = await deps.transcripts.fetchTranscript(candidate.id, [deps.lang, "en"]).catch(() => null);
    if (!transcript) continue;
    try {
      const result = await concludeLetsPlay(deps.llm, {
        mode: "transcript",
        gameTitle: game.title,
        video: candidate,
        transcript: transcript.text,
        lang: deps.lang,
      });
      if (!result.relevant) {
        irrelevant.add(candidate.id);
        continue;
      }
      return save({ ...videoFields(candidate), status: "ok", source: "captions", conclusion: result.conclusion, model: deps.llm.model });
    } catch (error) {
      errors.push(`captions ${candidate.id}: ${message(error)}`);
    }
  }

  // No usable captions: one (expensive) attempt with Gemini watching the most viewed remaining video.
  const top = candidates.find((c) => !irrelevant.has(c.id));
  if (!top) return save({ ...empty, status: "not_found" });
  const input = {
    mode: "video" as const,
    gameTitle: game.title,
    video: top,
    endSeconds: Math.min(top.durationSeconds, deps.videoMinutes * 60),
    lang: deps.lang,
  };
  for (const llm of [deps.videoLlm, deps.llm].filter((m): m is JsonLlm => Boolean(m))) {
    try {
      const result = await concludeLetsPlay(llm, input, { timeoutMs: VIDEO_TIMEOUT_MS });
      if (!result.relevant) return save({ ...empty, status: "not_found" });
      return save({ ...videoFields(top), status: "ok", source: "video", conclusion: result.conclusion, model: llm.model });
    } catch (error) {
      errors.push(`video ${top.id} (${llm.model}): ${message(error)}`);
    }
  }
  return save({ ...videoFields(top), status: "no_transcript", source: null, conclusion: null, error: errors.join("; ") });
}
