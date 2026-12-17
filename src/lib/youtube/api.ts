// YouTube Data API v3 (public data, API key): find the most viewed let's play of a game.
import { z } from "zod";

const API = "https://www.googleapis.com/youtube/v3";
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const SEARCH_RESULTS = 50; // one search.list call costs 100 units regardless of maxResults
const MIN_DURATION_SECONDS = 10 * 60;

const searchResponse = z.object({
  items: z.array(z.object({ id: z.object({ videoId: z.string().regex(VIDEO_ID).optional() }) })).default([]),
});

const videosResponse = z.object({
  items: z
    .array(
      z.object({
        id: z.string().regex(VIDEO_ID),
        snippet: z.object({
          title: z.string(),
          channelTitle: z.string().default(""),
          defaultAudioLanguage: z.string().optional(),
          liveBroadcastContent: z.string().optional(),
        }),
        statistics: z.object({ viewCount: z.coerce.number().int().nonnegative().default(0) }).default({ viewCount: 0 }),
        contentDetails: z.object({ duration: z.string() }),
        status: z.object({ embeddable: z.boolean().optional(), privacyStatus: z.string().optional() }).optional(),
      }),
    )
    .default([]),
});

export type VideoCandidate = {
  id: string;
  url: string;
  title: string;
  channel: string;
  views: number;
  durationSeconds: number;
  language: string | null;
};

export class YouTubeError extends Error {
  constructor(message: string, readonly status?: number, readonly quotaExceeded = false) {
    super(message);
    this.name = "YouTubeError";
  }
}

export interface YouTubeApi {
  /** search.list (100 units) + videos.list (1 unit) → candidates with real stats. */
  searchVideos(query: string): Promise<VideoCandidate[]>;
}

/** ISO 8601 duration (PT1H2M3S) → seconds; null for live/unknown. */
export function parseDuration(value: string): number | null {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(value);
  if (!m || value === "P0D") return null;
  const [, d = "0", h = "0", min = "0", s = "0"] = m;
  return ((Number(d) * 24 + Number(h)) * 60 + Number(min)) * 60 + Number(s);
}

export function createYouTubeApi({ apiKey, fetch: fetchImpl = fetch }: { apiKey: string; fetch?: typeof fetch }): YouTubeApi {
  async function get<S extends z.ZodType>(path: string, params: Record<string, string>, schema: S): Promise<z.output<S>> {
    const url = new URL(`${API}/${path}`);
    for (const [k, v] of Object.entries({ ...params, key: apiKey })) url.searchParams.set(k, v);
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(15_000) });
    const body: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const reason = (body as { error?: { errors?: Array<{ reason?: string }> } })?.error?.errors?.[0]?.reason;
      // Never echo the URL: it contains the API key.
      throw new YouTubeError(`YouTube ${path}: HTTP ${res.status}${reason ? ` (${reason})` : ""}`, res.status, reason === "quotaExceeded");
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new YouTubeError(`YouTube ${path}: unexpected response shape`);
    return parsed.data;
  }

  return {
    async searchVideos(query) {
      const search = await get(
        "search",
        { part: "id", type: "video", order: "viewCount", maxResults: String(SEARCH_RESULTS), safeSearch: "moderate", q: query },
        searchResponse,
      );
      const ids = [...new Set(search.items.map((i) => i.id.videoId).filter((id): id is string => Boolean(id)))];
      if (ids.length === 0) return [];
      const videos = await get("videos", { part: "snippet,statistics,contentDetails,status", id: ids.join(",") }, videosResponse);
      return videos.items
        .filter((v) => v.snippet.liveBroadcastContent !== "live" && v.status?.privacyStatus !== "private")
        .flatMap((v) => {
          const durationSeconds = parseDuration(v.contentDetails.duration);
          if (durationSeconds == null) return [];
          return [
            {
              id: v.id,
              url: `https://www.youtube.com/watch?v=${v.id}`,
              title: v.snippet.title,
              channel: v.snippet.channelTitle,
              views: v.statistics.viewCount,
              durationSeconds,
              language: v.snippet.defaultAudioLanguage ?? null,
            },
          ];
        });
    },
  };
}

/** Lowercase, no diacritics/punctuation; «ё» → «е». */
export function normalizeTitle(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const LETS_PLAY = /\b(let ?s ?play|letsplay|playthrough|walkthrough|gameplay|part \d+|episode \d+|ep \d+|first impressions|blind)\b|прохождени|летсплей|стрим|часть \d+|серия \d+/u;
// `\b` is ASCII-only even with the u flag, so Cyrillic alternatives sit outside the word-boundary group.
const NOT_LETS_PLAY = /\b(trailer|teaser|ost|soundtrack|music|reveal|announcement|no commentary|nocommentary)\b|трейлер|без комментариев/u;
const SEQUEL_TOKEN = /^(\d+|ii|iii|iv|v|vi|vii|viii|ix|x)$/;

/**
 * Does the video title refer to this game (and not to another part of the series)?
 * The main title (before «:» / « - ») must appear as whole words; every number in the game title must
 * appear too; a sequel number right after the main title that the game doesn't have rules the video out.
 */
export function matchesGame(videoTitle: string, gameTitle: string): boolean {
  const video = ` ${normalizeTitle(videoTitle)} `;
  const main = normalizeTitle(gameTitle.split(/:| [-–—] /)[0] ?? gameTitle);
  if (!main) return false;
  const at = video.indexOf(` ${main} `);
  if (at < 0) return false;

  const gameTokens = new Set(normalizeTitle(gameTitle).split(" "));
  const videoTokens = new Set(video.trim().split(" "));
  for (const token of gameTokens) if (/^\d+$/.test(token) && !videoTokens.has(token)) return false;

  const next = video.slice(at + main.length + 2).split(" ")[0] ?? "";
  return !(SEQUEL_TOKEN.test(next) && !gameTokens.has(next));
}

export function isLetsPlay(videoTitle: string): boolean {
  const title = normalizeTitle(videoTitle).replace(/\blets\b/g, "let s");
  return LETS_PLAY.test(title) && !NOT_LETS_PLAY.test(title);
}

/** Suitable let's plays of the game, most viewed first. */
export function rankLetsPlays(candidates: VideoCandidate[], gameTitle: string): VideoCandidate[] {
  return candidates
    .filter((c) => c.durationSeconds >= MIN_DURATION_SECONDS && matchesGame(c.title, gameTitle) && isLetsPlay(c.title))
    .sort((a, b) => b.views - a.views || a.id.localeCompare(b.id));
}

export const letsPlayQuery = (gameTitle: string) => `${gameTitle} let's play`;
