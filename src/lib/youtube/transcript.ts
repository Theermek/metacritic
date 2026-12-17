// Captions of a public video. The Data API only serves captions to the video's owner (OAuth), so we use
// the player endpoint the Android app uses. Unofficial and often refused from datacenter IPs
// ("confirm you're not a bot") — callers must treat null as "no transcript" and fall back.
import { z } from "zod";

const PLAYER_URL = "https://www.youtube.com/youtubei/v1/player?prettyPrint=false";
const ANDROID_CLIENT = { clientName: "ANDROID", clientVersion: "20.10.38", androidSdkVersion: 30 };
const ANDROID_UA = `com.google.android.youtube/${ANDROID_CLIENT.clientVersion} (Linux; U; Android 11) gzip`;
const TIMEDTEXT = /^https:\/\/www\.youtube\.com\/api\/timedtext\?/;

const playerResponse = z.object({
  playabilityStatus: z.object({ status: z.string(), reason: z.string().optional() }).optional(),
  captions: z
    .object({
      playerCaptionsTracklistRenderer: z.object({
        captionTracks: z
          .array(z.object({ baseUrl: z.string(), languageCode: z.string(), kind: z.string().optional() }))
          .default([]),
      }),
    })
    .optional(),
});

const timedText = z.object({
  events: z
    .array(z.object({ tStartMs: z.number().optional(), segs: z.array(z.object({ utf8: z.string() })).optional() }))
    .default([]),
});

export type CaptionTrack = { baseUrl: string; languageCode: string; kind?: string };
export type Transcript = { text: string; language: string; automatic: boolean };

export interface TranscriptSource {
  /** null — no captions available or YouTube refused the request. */
  fetchTranscript(videoId: string, preferred: string[]): Promise<Transcript | null>;
}

/** Manual captions in a preferred language → manual in any → auto-generated in a preferred → any auto. */
export function pickTrack(tracks: CaptionTrack[], preferred: string[]): CaptionTrack | null {
  const base = (code: string) => code.toLowerCase().split("-")[0];
  const rank = (t: CaptionTrack) => {
    const auto = t.kind === "asr" ? 2 : 0;
    const lang = preferred.indexOf(base(t.languageCode));
    return auto + (lang >= 0 ? lang / 100 : 1);
  };
  return [...tracks].filter((t) => TIMEDTEXT.test(t.baseUrl)).sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/** json3 timed text → plain text with a «[mm:ss]» marker roughly every minute (helps the model follow the video). */
export function timedTextToPlain(json: unknown): string {
  const { events } = timedText.parse(json);
  const lines: string[] = [];
  let nextMarker = 0;
  for (const event of events) {
    const text = (event.segs ?? []).map((s) => s.utf8).join("").replace(/\s+/g, " ").trim();
    if (!text) continue;
    const ms = event.tStartMs ?? 0;
    if (ms >= nextMarker) {
      const total = Math.floor(ms / 1000);
      lines.push(`\n[${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}]`);
      nextMarker = ms + 60_000;
    }
    lines.push(text);
  }
  return lines.join(" ").replace(/ \n/g, "\n").trim();
}

export function createTranscriptSource({ fetch: fetchImpl = fetch }: { fetch?: typeof fetch } = {}): TranscriptSource {
  return {
    async fetchTranscript(videoId, preferred) {
      const player = await fetchImpl(PLAYER_URL, {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": ANDROID_UA },
        body: JSON.stringify({ context: { client: { ...ANDROID_CLIENT, hl: "en" } }, videoId }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!player.ok) return null;
      const parsed = playerResponse.safeParse(await player.json().catch(() => null));
      if (!parsed.success || parsed.data.playabilityStatus?.status !== "OK") return null;

      const track = pickTrack(parsed.data.captions?.playerCaptionsTracklistRenderer.captionTracks ?? [], preferred);
      if (!track) return null;
      const res = await fetchImpl(`${track.baseUrl}&fmt=json3`, {
        headers: { "user-agent": ANDROID_UA },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) return null;
      const body = await res.text();
      if (!body.trim()) return null; // YouTube answers 200 with an empty body when it wants a PO token
      let text: string;
      try {
        text = timedTextToPlain(JSON.parse(body));
      } catch {
        return null;
      }
      return text ? { text, language: track.languageCode, automatic: track.kind === "asr" } : null;
    },
  };
}
