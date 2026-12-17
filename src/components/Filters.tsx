import type { CatalogQuery } from "@/lib/catalog/query";
import type { PlatformRef } from "@/lib/db/catalog-repo";
import { AutoSubmitSelect } from "./AutoSubmitSelect";

const SORT_LABELS = {
  metascore: "Metascore",
  userscore: "Оценка игроков",
  release: "Дата выхода",
  title: "Название",
} as const;

const control =
  "h-10 rounded-lg border border-zinc-300 bg-white px-3 text-sm dark:border-zinc-700 dark:bg-zinc-900 focus:outline-2 focus:outline-emerald-600";

type Props = { query: CatalogQuery; platforms: Array<PlatformRef & { count: number }> };

/** Plain GET form: filters live in the URL, so every state is linkable and works without JS. */
export function Filters({ query, platforms }: Props) {
  return (
    <form method="get" action="/" role="search" className="flex flex-wrap items-end gap-3">
      <label className="flex min-w-56 flex-1 flex-col gap-1 text-xs text-zinc-500">
        Поиск по названию
        <input
          type="search"
          name="q"
          defaultValue={query.q}
          maxLength={100}
          placeholder="Например, Elden Ring"
          className={`${control} text-zinc-900 dark:text-zinc-100`}
        />
      </label>
      <label className="flex flex-col gap-1 text-xs text-zinc-500">
        Платформа
        <AutoSubmitSelect name="platform" defaultValue={query.platform ?? ""} className={`${control} text-zinc-900 dark:text-zinc-100`}>
          <option value="">Все платформы</option>
          {platforms.map((p) => (
            <option key={p.slug} value={p.slug}>
              {p.name} ({p.count})
            </option>
          ))}
        </AutoSubmitSelect>
      </label>
      <label className="flex flex-col gap-1 text-xs text-zinc-500">
        Сортировка
        <AutoSubmitSelect name="sort" defaultValue={query.sort ?? ""} className={`${control} text-zinc-900 dark:text-zinc-100`}>
          <option value="">{query.q ? "По релевантности" : "По умолчанию"}</option>
          {Object.entries(SORT_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </AutoSubmitSelect>
      </label>
      <button
        type="submit"
        className="h-10 rounded-lg bg-emerald-600 px-4 text-sm font-medium text-white hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
      >
        Найти
      </button>
    </form>
  );
}
