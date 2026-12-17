import { GoogleGenAI, MediaResolution, type ContentListUnion } from "@google/genai";
import { z } from "zod";

/** A public YouTube video the model watches itself (Gemini fetches it; we never download media). */
export type VideoInput = { url: string; startSeconds?: number; endSeconds: number };

export type JsonRequest<S extends z.ZodType> = {
  system: string;
  prompt: string;
  schema: S;
  maxOutputTokens?: number;
  video?: VideoInput;
  /** Hard cap on the whole call including SDK retries. */
  timeoutMs?: number;
};

/** Low resolution and a frame every 5 s: commentary carries the meaning, ~2.3k tokens per video minute. */
const VIDEO_FPS = 0.2;

/** Minimal seam between the pipeline and the model provider; tests use a fake. */
export interface JsonLlm {
  readonly model: string;
  generateJson<S extends z.ZodType>(request: JsonRequest<S>): Promise<z.output<S>>;
}

export class LlmError extends Error {
  constructor(message: string, readonly model: string) {
    super(message);
    this.name = "LlmError";
  }
}

export function createGeminiLlm({ apiKey, model }: { apiKey: string; model: string }): JsonLlm {
  const ai = new GoogleGenAI({
    apiKey,
    // SDK retries 408/429/5xx with exponential backoff.
    httpOptions: { timeout: 60_000, retryOptions: { attempts: 4, initialDelay: 2, maxDelay: 30 } },
  });

  return {
    model,
    async generateJson({ system, prompt, schema, maxOutputTokens = 2048, video, timeoutMs }) {
      const contents: ContentListUnion = video
        ? [
            {
              role: "user",
              parts: [
                {
                  fileData: { fileUri: video.url },
                  videoMetadata: {
                    startOffset: `${video.startSeconds ?? 0}s`,
                    endOffset: `${video.endSeconds}s`,
                    fps: VIDEO_FPS,
                  },
                },
                { text: prompt },
              ],
            },
          ]
        : prompt;
      const response = await ai.models.generateContent({
        model,
        contents,
        config: {
          ...(video && { mediaResolution: MediaResolution.MEDIA_RESOLUTION_LOW }),
          ...(timeoutMs && { abortSignal: AbortSignal.timeout(timeoutMs), httpOptions: { timeout: timeoutMs } }),
          systemInstruction: system,
          temperature: 0.3,
          maxOutputTokens,
          responseMimeType: "application/json",
          responseJsonSchema: z.toJSONSchema(schema, { target: "openapi-3.0" }),
        },
      });

      const text = response.text;
      if (!text) {
        const reason = response.candidates?.[0]?.finishReason ?? response.promptFeedback?.blockReason ?? "unknown";
        throw new LlmError(`Empty response (${reason})`, model);
      }
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        throw new LlmError(`Response is not JSON: ${text.slice(0, 200)}`, model);
      }
      const parsed = schema.safeParse(json);
      if (!parsed.success) throw new LlmError(`Response does not match schema: ${parsed.error.message}`, model);
      return parsed.data;
    },
  };
}
