import { db } from "@/lib/db/client";
import { getMonitoringSnapshot } from "@/lib/db/monitoring-repo";
import { env } from "@/lib/env";
import { dayInTimeZone } from "@/lib/pipeline/day";

export const dynamic = "force-dynamic";

/** Monitoring snapshot polled by /admin. Read-only: run/job statuses and our own error messages. */
export async function GET() {
  const now = new Date();
  const snapshot = await getMonitoringSnapshot(db(), dayInTimeZone(now, env().APP_TZ), now);
  return Response.json(snapshot, { headers: { "Cache-Control": "no-store" } });
}
