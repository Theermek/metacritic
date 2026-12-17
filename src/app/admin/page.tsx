import type { Metadata } from "next";
import Link from "next/link";
import { Monitor } from "@/components/admin/Monitor";
import { db } from "@/lib/db/client";
import { getMonitoringSnapshot } from "@/lib/db/monitoring-repo";
import { env } from "@/lib/env";
import { dayInTimeZone } from "@/lib/pipeline/day";
import { isAdmin } from "./session";

export const metadata: Metadata = { title: "Мониторинг — Metacritic Games", robots: { index: false } };

export default async function AdminPage() {
  const now = new Date();
  const [snapshot, admin] = await Promise.all([
    getMonitoringSnapshot(db(), dayInTimeZone(now, env().APP_TZ), now),
    isAdmin(),
  ]);

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-8">
      <header className="flex flex-col gap-1">
        <Link href="/" className="text-sm text-zinc-500 hover:underline">
          ← Каталог
        </Link>
        <h1 className="text-3xl font-bold tracking-tight">Мониторинг краулера</h1>
        <p className="text-sm text-zinc-500">
          Прогоны запускаются каждый час: 20 игр, которые сегодня ещё не обрабатывались. Статусы обновляются в реальном времени.
        </p>
      </header>
      <Monitor initial={snapshot} admin={admin} />
    </main>
  );
}
