export const RUN_STATUS = {
  running: { label: "Идёт", tone: "bg-sky-500/15 text-sky-600 dark:text-sky-400" },
  succeeded: { label: "Успешно", tone: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" },
  partial: { label: "Частично", tone: "bg-amber-500/15 text-amber-700 dark:text-amber-400" },
  failed: { label: "Ошибка", tone: "bg-rose-500/15 text-rose-700 dark:text-rose-400" },
} as const;

export const JOB_STATUS = {
  queued: { label: "В очереди", tone: "bg-zinc-500/15 text-zinc-600 dark:text-zinc-400" },
  running: { label: "В работе", tone: "bg-sky-500/15 text-sky-600 dark:text-sky-400" },
  done: { label: "Готово", tone: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" },
  failed: { label: "Ошибка", tone: "bg-rose-500/15 text-rose-700 dark:text-rose-400" },
} as const;

export const JOB_STEP: Record<string, string> = {
  details: "Данные с Metacritic",
  reviews: "Отзывы",
  summaries: "Сводки отзывов",
  letsplay: "Летсплей",
  similar: "Похожие игры",
};

export const TRIGGER: Record<string, string> = { cron: "По расписанию", manual: "Вручную" };

const time = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZone: "Europe/Moscow",
});

export const formatTime = (value: string | null) => (value ? time.format(new Date(value)) : "—");

export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m} мин ${String(s).padStart(2, "0")} с` : `${s} с`;
}

/** Duration of a run/job: finished → fixed, still going → live against `now`. */
export function elapsed(startedAt: string | null, finishedAt: string | null, now: number): string {
  if (!startedAt) return "—";
  return formatDuration((finishedAt ? Date.parse(finishedAt) : now) - Date.parse(startedAt));
}
