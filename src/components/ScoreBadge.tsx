type Props = { kind: "metascore" | "userscore"; value: number | null; size?: "sm" | "lg" };

/** Metacritic colour bands: critics 75+/50–74/<50, users 7.5+/5–7.4/<5. */
function tone(kind: Props["kind"], value: number): string {
  const v = kind === "metascore" ? value : value * 10;
  if (v >= 75) return "bg-emerald-600 text-white";
  if (v >= 50) return "bg-amber-400 text-zinc-900";
  return "bg-rose-600 text-white";
}

export function ScoreBadge({ kind, value, size = "sm" }: Props) {
  const label = kind === "metascore" ? "Metascore" : "Оценка игроков";
  const box = size === "lg" ? "h-14 w-14 text-2xl" : "h-9 w-9 text-sm";
  const shape = kind === "metascore" ? "rounded-md" : "rounded-full";
  if (value == null) {
    return (
      <span
        title={`${label}: пока нет`}
        className={`${box} ${shape} inline-flex shrink-0 items-center justify-center border border-zinc-300 font-semibold text-zinc-400 dark:border-zinc-700 dark:text-zinc-500`}
      >
        tbd
      </span>
    );
  }
  const text = kind === "metascore" ? String(value) : value.toFixed(1);
  return (
    <span
      title={`${label}: ${text}`}
      className={`${box} ${shape} ${tone(kind, value)} inline-flex shrink-0 items-center justify-center font-bold tabular-nums`}
    >
      {text}
    </span>
  );
}
