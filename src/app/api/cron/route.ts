import { hasBearer } from "@/lib/auth";
import { env } from "@/lib/env";
import { triggerCrawl } from "@/lib/pipeline/trigger";

export const dynamic = "force-dynamic";

/**
 * Hourly tick. Called by GitHub Actions (POST) and Vercel Cron (GET, daily backup on Hobby);
 * both send `Authorization: Bearer $CRON_SECRET`.
 */
async function handle(request: Request) {
  if (!hasBearer(request, env().CRON_SECRET)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await triggerCrawl("cron");
  return Response.json(result, { status: result.status === "started" ? 202 : 409 });
}

export { handle as GET, handle as POST };
