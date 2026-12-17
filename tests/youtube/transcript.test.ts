import { describe, expect, it } from "vitest";
import { createTranscriptSource, pickTrack, timedTextToPlain, type CaptionTrack } from "@/lib/youtube/transcript";
import { fakeFetch, jsonResponse, loadFixture } from "../helpers/fixtures";

type Player = { captions: { playerCaptionsTracklistRenderer: { captionTracks: CaptionTrack[] } } };
const tracks = loadFixture<Player>("youtube/player-ok").captions.playerCaptionsTracklistRenderer.captionTracks;

describe("pickTrack", () => {
  it("prefers manual captions, then preferred languages, and ignores foreign hosts", () => {
    expect(pickTrack(tracks, ["ru", "en"])?.baseUrl).toBe("https://www.youtube.com/api/timedtext?v=AAAAAAAAAA4&lang=en");
    // The manual Russian track points to another host — never fetched.
    expect(pickTrack(tracks.slice(2), ["ru", "en"])).toMatchObject({ languageCode: "de-DE", kind: "asr" });
    expect(pickTrack([tracks[0], tracks[2]], ["de"])).toMatchObject({ languageCode: "de-DE" });
    expect(pickTrack([], ["en"])).toBeNull();
  });
});

describe("timedTextToPlain", () => {
  it("joins segments and adds a minute marker", () => {
    expect(timedTextToPlain(loadFixture("youtube/timedtext"))).toBe(
      "[00:00] hey everyone welcome back the ODM gear feels amazing\n[01:05] but the loading times are rough",
    );
  });
});

describe("transcript source", () => {
  const timedtext = () => new Response(JSON.stringify(loadFixture("youtube/timedtext")), { status: 200 });

  it("fetches captions through the Android player endpoint", async () => {
    const fake = fakeFetch([
      [/\/youtubei\/v1\/player$/, () => jsonResponse(loadFixture("youtube/player-ok"))],
      [/\/api\/timedtext$/, timedtext],
    ]);
    const transcript = await createTranscriptSource({ fetch: fake.fetch }).fetchTranscript("AAAAAAAAAA4", ["ru", "en"]);
    expect(transcript).toMatchObject({ language: "en", automatic: false });
    expect(transcript?.text).toContain("loading times");
    expect(fake.calls[1].searchParams.get("fmt")).toBe("json3");
    expect(fake.calls[1].searchParams.get("kind")).toBeNull();
  });

  it("returns null when YouTube asks to sign in", async () => {
    const fake = fakeFetch([[/\/youtubei\/v1\/player$/, () => jsonResponse(loadFixture("youtube/player-login-required"))]]);
    expect(await createTranscriptSource({ fetch: fake.fetch }).fetchTranscript("AAAAAAAAAA4", ["en"])).toBeNull();
  });

  it("returns null on the empty 200 YouTube sends without a PO token", async () => {
    const fake = fakeFetch([
      [/\/youtubei\/v1\/player$/, () => jsonResponse(loadFixture("youtube/player-ok"))],
      [/\/api\/timedtext$/, () => new Response("", { status: 200 })],
    ]);
    expect(await createTranscriptSource({ fetch: fake.fetch }).fetchTranscript("AAAAAAAAAA4", ["en"])).toBeNull();
  });
});
