import { db } from "@/lib/db/client";
import { env } from "@/lib/env";
import { createGeminiEmbedder } from "@/lib/llm/embeddings";
import { createGeminiLlm } from "@/lib/llm/gemini";
import { createMetacriticClient } from "@/lib/metacritic/client";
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
