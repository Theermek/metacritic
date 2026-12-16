ALTER TABLE "games" ADD COLUMN "embedding" vector(768);--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "embedding_hash" text;--> statement-breakpoint
CREATE INDEX "games_embedding_idx" ON "games" USING hnsw ("embedding" vector_cosine_ops);