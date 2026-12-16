import { desc } from "drizzle-orm";
import { hasBearer } from "@/lib/auth";
import { db } from "@/lib/db/client";
import { crawlRuns } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { triggerCrawl } from "@/lib/pipeline/trigger";

export const dynamic = "force-dynamic";

/** Recent runs — read-only, no secrets inside. */
export async function GET() {
  const runs = await db().select().from(crawlRuns).orderBy(desc(crawlRuns.startedAt)).limit(20);
  return Response.json({ runs });
}

/** Manual "run now". Admin only: every run spends Metacritic requests and LLM quota. */
export async function POST(request: Request) {
  if (!hasBearer(request, env().ADMIN_TOKEN)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await triggerCrawl("manual");
  return Response.json(result, { status: result.status === "started" ? 202 : 409 });
}
