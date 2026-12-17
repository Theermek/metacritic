"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { JobView, MonitoringSnapshot } from "@/lib/db/monitoring-repo";
import { LoginForm, RunControls } from "./AdminControls";
import { Badge } from "./Badge";
import { elapsed, formatTime, JOB_STATUS, JOB_STEP, RUN_STATUS, TRIGGER } from "./labels";

/** Poll fast while a run is going, slowly otherwise; never while the tab is hidden. */
const ACTIVE_POLL_MS = 2000;
const IDLE_POLL_MS = 10_000;

function useSnapshot(initial: MonitoringSnapshot) {
  const [snapshot, setSnapshot] = useState(initial);
  const [error, setError] = useState(false);
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const res = await fetch("/api/admin/status", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      setSnapshot(await res.json());
      setError(false);
    } catch {
      setError(true);
    } finally {
      inFlight.current = false;
    }
  }, []);

  const running = snapshot.current?.status === "running";
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const id = setInterval(tick, running ? ACTIVE_POLL_MS : IDLE_POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [running, refresh]);

  return { snapshot, error, refresh, running };
}

/** Client clock for live durations; starts from server time so the first render matches SSR. */
function useNow(serverTime: string, live: boolean) {
  const [now, setNow] = useState(() => Date.parse(serverTime));
  // Only unfinished runs/jobs use `now`, and those exist only while a run is live.
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [live]);
  return now;
}

function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      {hint && <div className="mt-1 text-xs text-zinc-500">{hint}</div>}
    </div>
  );
}

function phase(status: string, jobs: JobView[]): string {
  if (status !== "running") return "Завершён";
  if (jobs.length === 0) return "Выбор игр";
  if (jobs.every((j) => j.status === "done" || j.status === "failed")) return "Пересчёт похожих игр";
  return "Обработка игр";
}

function JobsTable({ jobs, now }: { jobs: JobView[]; now: number }) {
  if (jobs.length === 0) return <p className="text-sm text-zinc-500">Задач пока нет.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-2xl text-left text-sm">
        <thead className="text-xs text-zinc-500">
          <tr className="border-b border-zinc-200 dark:border-zinc-800">
            <th className="py-2 pr-3 font-medium">Игра</th>
            <th className="py-2 pr-3 font-medium">Статус</th>
            <th className="py-2 pr-3 font-medium">Этап</th>
            <th className="py-2 pr-3 font-medium">Попыток</th>
            <th className="py-2 pr-3 font-medium">Время</th>
            <th className="py-2 font-medium">Ошибка</th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((job) => {
            const status = JOB_STATUS[job.status];
            return (
              <tr key={job.id} className="border-b border-zinc-100 align-top last:border-0 dark:border-zinc-900">
                <td className="py-2 pr-3">
                  {job.status === "done" ? (
                    <Link href={`/games/${job.slug}`} className="hover:underline">
                      {job.title ?? job.slug}
                    </Link>
                  ) : (
                    (job.title ?? job.slug)
                  )}
                </td>
                <td className="py-2 pr-3">
                  <Badge label={status.label} tone={status.tone} pulse={job.status === "running"} />
                </td>
                <td className="py-2 pr-3 text-zinc-500">{job.step ? (JOB_STEP[job.step] ?? job.step) : "—"}</td>
                <td className="py-2 pr-3 tabular-nums">{job.attempts}</td>
                <td className="py-2 pr-3 tabular-nums text-zinc-500">{elapsed(job.startedAt, job.finishedAt, now)}</td>
                <td className="max-w-xs py-2 text-xs break-words text-rose-600">{job.error}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function Monitor({ initial, admin }: { initial: MonitoringSnapshot; admin: boolean }) {
  const { snapshot, error, refresh, running } = useSnapshot(initial);
  const now = useNow(snapshot.serverTime, running);
  const run = snapshot.current;
  const jobs = run?.jobs ?? [];
  const done = jobs.filter((j) => j.status === "done").length;
  const failed = jobs.filter((j) => j.status === "failed").length;
  const total = run?.gamesSelected || jobs.length;
  const progress = total > 0 ? Math.round(((done + failed) / total) * 100) : 0;

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-3 rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Управление</h2>
          <span className="flex items-center gap-2 text-xs text-zinc-500" aria-live="polite">
            <span aria-hidden className={`h-2 w-2 rounded-full ${error ? "bg-rose-500" : running ? "animate-pulse bg-emerald-500" : "bg-zinc-400"}`} />
            {error
              ? "Нет связи с сервером, повторяем…"
              : `Обновляется каждые ${(running ? ACTIVE_POLL_MS : IDLE_POLL_MS) / 1000} с · ${formatTime(snapshot.serverTime)}`}
          </span>
        </div>
        {admin ? (
          <RunControls running={running} onStarted={refresh} />
        ) : (
          <>
            <p className="text-sm text-zinc-500">
              Мониторинг доступен всем, а запуск прогона — только администратору: каждый прогон тратит запросы к Metacritic и квоту LLM.
            </p>
            <LoginForm />
          </>
        )}
      </section>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Текущий прогон"
          value={run ? <Badge {...RUN_STATUS[run.status]} pulse={running} /> : "—"}
          hint={run ? `#${run.id} · ${phase(run.status, jobs)}` : "Прогонов ещё не было"}
        />
        <Stat label="Обработано / ошибок" value={`${done} / ${failed}`} hint={total ? `из ${total} выбранных` : undefined} />
        <Stat label="Игр обработано сегодня" value={snapshot.catalog.processedToday} />
        <Stat label="Игр в каталоге" value={snapshot.catalog.games} />
      </section>

      {run && (
        <section className="flex flex-col gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xl font-semibold">
              Прогон #{run.id} <span className="text-sm font-normal text-zinc-500">· {TRIGGER[run.trigger]}</span>
            </h2>
            <span className="text-sm text-zinc-500 tabular-nums">
              {formatTime(run.startedAt)} · {elapsed(run.startedAt, run.finishedAt, now)}
              {run.source && ` · источник: ${run.source}`}
            </span>
          </div>
          <div
            className="h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800"
            role="progressbar"
            aria-valuenow={progress}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Прогресс прогона"
          >
            <div className="flex h-full transition-all duration-500">
              <div className="bg-emerald-500" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
              <div className="bg-rose-500" style={{ width: `${total ? (failed / total) * 100 : 0}%` }} />
            </div>
          </div>
          {run.error && <p className="text-sm text-rose-600">{run.error}</p>}
          <JobsTable jobs={jobs} now={now} />
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Ошибки за сутки</h2>
        {snapshot.errors.length === 0 ? (
          <p className="text-sm text-zinc-500">Ошибок нет.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-zinc-100 rounded-xl border border-zinc-200 dark:divide-zinc-900 dark:border-zinc-800">
            {snapshot.errors.map((e, i) => (
              <li key={`${e.runId}-${e.slug}-${i}`} className="flex flex-col gap-1 p-3 text-sm sm:flex-row sm:gap-4">
                <span className="shrink-0 text-xs text-zinc-500 tabular-nums sm:w-36">
                  {formatTime(e.at)} · #{e.runId}
                </span>
                <span className="shrink-0 font-medium sm:w-56">{e.title ?? e.slug}</span>
                <span className="text-xs break-words text-rose-600">
                  {e.step && `${JOB_STEP[e.step] ?? e.step}: `}
                  {e.error}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">История прогонов</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-2xl text-left text-sm">
            <thead className="text-xs text-zinc-500">
              <tr className="border-b border-zinc-200 dark:border-zinc-800">
                <th className="py-2 pr-3 font-medium">#</th>
                <th className="py-2 pr-3 font-medium">Статус</th>
                <th className="py-2 pr-3 font-medium">Запуск</th>
                <th className="py-2 pr-3 font-medium">Начало</th>
                <th className="py-2 pr-3 font-medium">Длительность</th>
                <th className="py-2 pr-3 font-medium">Источник</th>
                <th className="py-2 font-medium">Готово / ошибок / выбрано</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.runs.map((r) => (
                <tr key={r.id} className="border-b border-zinc-100 last:border-0 dark:border-zinc-900">
                  <td className="py-2 pr-3 tabular-nums">{r.id}</td>
                  <td className="py-2 pr-3">
                    <Badge {...RUN_STATUS[r.status]} pulse={r.status === "running"} />
                  </td>
                  <td className="py-2 pr-3 text-zinc-500">{TRIGGER[r.trigger]}</td>
                  <td className="py-2 pr-3 tabular-nums text-zinc-500">{formatTime(r.startedAt)}</td>
                  <td className="py-2 pr-3 tabular-nums">{elapsed(r.startedAt, r.finishedAt, now)}</td>
                  <td className="py-2 pr-3 text-zinc-500">{r.source ?? "—"}</td>
                  <td className="py-2 tabular-nums">
                    {r.status === "running" ? "…" : `${r.gamesProcessed} / ${r.gamesFailed} / ${r.gamesSelected}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
