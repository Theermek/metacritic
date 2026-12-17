import { db } from "@/lib/db/client";
import { env } from "@/lib/env";
import { createGeminiEmbedder } from "@/lib/llm/embeddings";
import { createGeminiLlm } from "@/lib/llm/gemini";
import { createMetacriticClient } from "@/lib/metacritic/client";
import { createYouTubeApi } from "@/lib/youtube/api";
import { createTranscriptSource } from "@/lib/youtube/transcript";
import type { LetsPlayDeps } from "./letsplay";
import type { ProcessDeps } from "./process-game";

/** Production wiring for pipeline steps. Each step builds its own (steps run in separate invocations). */
export function pipelineDeps(): ProcessDeps {
  const config = env();
  return {
    db: db(),
    client: createMetacriticClient({ concurrency: config.SCRAPER_CONCURRENCY, minIntervalMs: 500 }),
    llm: config.GEMINI_API_KEY
      ? createGeminiLlm({ apiKey: config.GEMINI_API_KEY, model: config.LLM_MODEL_SUMMARY })
      : null,
    embedder: config.GEMINI_API_KEY
      ? createGeminiEmbedder({ apiKey: config.GEMINI_API_KEY, model: config.LLM_MODEL_EMBEDDING })
      : null,
    lang: config.SUMMARY_LANG,
  };
}

/** null when YouTube or Gemini isn't configured — the let's play step is then skipped. */
export function letsPlayDeps(): LetsPlayDeps | null {
  const config = env();
  if (!config.YOUTUBE_API_KEY || !config.GEMINI_API_KEY) return null;
  return {
    db: db(),
    youtube: createYouTubeApi({ apiKey: config.YOUTUBE_API_KEY }),
    transcripts: createTranscriptSource(),
    llm: createGeminiLlm({ apiKey: config.GEMINI_API_KEY, model: config.LLM_MODEL_CONCLUSION }),
    videoLlm: createGeminiLlm({ apiKey: config.GEMINI_API_KEY, model: config.LLM_MODEL_SUMMARY }),
    lang: config.SUMMARY_LANG,
    dailySearches: config.YOUTUBE_DAILY_SEARCHES,
    videoMinutes: config.LETSPLAY_VIDEO_MINUTES,
  };
}
