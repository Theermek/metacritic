import { createHash } from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import { EMBEDDING_DIMENSIONS } from "@/lib/db/schema";

export interface Embedder {
  readonly model: string;
  embed(text: string): Promise<number[]>;
}

const MAX_CHARS = 4000;

/**
 * What we embed: the description alone. Probing showed genre/title headers only add a shared baseline
 * that squeezes all cosine scores together; genres are scored separately anyway.
 */
export function embeddingText(game: { title: string; description?: string | null }): string {
  return (game.description?.trim() || game.title).slice(0, MAX_CHARS);
}

export function embeddingHash(text: string, model: string): string {
  return createHash("sha256").update(`${model}\n${text}`).digest("hex");
}

export function createGeminiEmbedder({ apiKey, model }: { apiKey: string; model: string }): Embedder {
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { timeout: 30_000, retryOptions: { attempts: 4, initialDelay: 2, maxDelay: 30 } },
  });
  return {
    model,
    async embed(text) {
      // One Content per text: gemini-embedding-2 merges parts of a single Content into one vector.
      const res = await ai.models.embedContent({
        model,
        contents: [{ role: "user", parts: [{ text }] }],
        config: { outputDimensionality: EMBEDDING_DIMENSIONS },
      });
      const values = res.embeddings?.[0]?.values;
      if (!values || values.length !== EMBEDDING_DIMENSIONS) {
        throw new Error(`Unexpected embedding size: ${values?.length ?? 0}`);
      }
      return values;
    },
  };
}
