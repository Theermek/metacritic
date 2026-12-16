import type { Db } from "@/lib/db/client";
import { findStoredGame, saveEmbedding, saveGame, type StoredGame, type SummaryUpdate } from "@/lib/db/games-repo";
import type { ReviewSummary } from "@/lib/db/schema";
import { embeddingHash, embeddingText, type Embedder } from "@/lib/llm/embeddings";
import type { JsonLlm } from "@/lib/llm/gemini";
import { hashReviews, summarizeReviews } from "@/lib/llm/review-summary";
import { fetchGame } from "@/lib/metacritic/api";
import type { MetacriticClient } from "@/lib/metacritic/client";
import type { Review } from "@/lib/metacritic/mappers";
import { startJob, updateJob } from "./run-store";

export type ProcessDeps = {
  db: Db;
  client: MetacriticClient;
  /** null → summaries are skipped (no API key); stored ones stay untouched. */
  llm: JsonLlm | null;
  /** null → no embedding; similar games fall back to description word overlap. */
  embedder: Embedder | null;
  lang: string;
  now?: () => Date;
};

export type SummaryOutcome = "generated" | "reused" | "skipped" | "failed";

export type ProcessResult = {
  slug: string;
  status: "done" | "failed";
  gameId?: number;
  summaries?: { critic: SummaryOutcome; user: SummaryOutcome };
  embedding?: SummaryOutcome;
  error?: string;
};

/** Embeds the description when it (or the model) changed. Failures are non-fatal: similarity has a fallback. */
async function refreshEmbedding(
  deps: ProcessDeps,
  gameId: number,
  game: { title: string; description?: string | null },
  stored: StoredGame | null,
): Promise<SummaryOutcome> {
  if (!deps.embedder) return "skipped";
  const text = embeddingText(game);
  const hash = embeddingHash(text, deps.embedder.model);
  if (stored?.embeddingHash === hash) return "reused";
  try {
    await saveEmbedding(deps.db, gameId, await deps.embedder.embed(text), hash);
    return "generated";
  } catch {
    return "failed";
  }
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 1000);

async function summary(
  deps: ProcessDeps,
  kind: Review["kind"],
  gameTitle: string,
  reviews: Review[],
  stored: StoredGame | null,
): Promise<{ outcome: SummaryOutcome; update?: SummaryUpdate; error?: string }> {
  const hash = hashReviews(reviews);
  const [storedHash, storedSummary]: [string | null, ReviewSummary | null] =
    kind === "critic"
      ? [stored?.criticReviewsHash ?? null, stored?.criticSummary ?? null]
      : [stored?.userReviewsHash ?? null, stored?.userSummary ?? null];

  // Same reviews as last time → the stored summary is still accurate; no LLM call.
  if (storedSummary && storedHash === hash) return { outcome: "reused" };
  if (reviews.length > 0 && !deps.llm) return { outcome: "skipped" };

  try {
    const result = await summarizeReviews(deps.llm!, { kind, gameTitle, reviews, lang: deps.lang, now: deps.now?.() });
    return { outcome: "generated", update: { summary: result, hash } };
  } catch (error) {
    return { outcome: "failed", error: `${kind} summary: ${message(error)}` };
  }
}

/**
 * One game end to end: Metacritic → summaries → database, with progress written to the job row.
 * Never throws for game-level problems — they end up in the job's error, so one bad game can't sink the run.
 * If only a summary fails, the fresh game data is still saved and the job is marked failed (retried next run).
 */
export async function processGame(deps: ProcessDeps, job: { id: number; slug: string }): Promise<ProcessResult> {
  const { db } = deps;
  const now = () => deps.now?.() ?? new Date();
  let step: "details" | "summaries" = "details";

  try {
    await startJob(db, job.id, now());
    const details = await fetchGame(deps.client, job.slug);
    if (!details) {
      await updateJob(db, job.id, { status: "failed", error: "Game not found on Metacritic", finishedAt: now() });
      return { slug: job.slug, status: "failed", error: "not found" };
    }

    step = "summaries";
    await updateJob(db, job.id, { step });
    const stored = await findStoredGame(db, job.slug);
    const [critic, user] = await Promise.all([
      summary(deps, "critic", details.game.title, details.criticReviews, stored),
      summary(deps, "user", details.game.title, details.userReviews, stored),
    ]);

    const gameId = await saveGame(db, details.game, details.platforms, {
      critic: critic.update,
      user: user.update,
      processedAt: now(),
    });

    const embedding = await refreshEmbedding(deps, gameId, details.game, stored);

    const errors = [critic.error, user.error].filter(Boolean).join("; ");
    const status = errors ? "failed" : "done";
    await updateJob(db, job.id, { status, gameId, error: errors || null, finishedAt: now() });
    return {
      slug: job.slug,
      status,
      gameId,
      summaries: { critic: critic.outcome, user: user.outcome },
      embedding,
      ...(errors && { error: errors }),
    };
  } catch (error) {
    const text = message(error);
    await updateJob(db, job.id, { status: "failed", step, error: text, finishedAt: now() }).catch(() => {});
    return { slug: job.slug, status: "failed", error: text };
  }
}
