import Link from "next/link";
import { Filters } from "@/components/Filters";
import { GameCard } from "@/components/GameCard";
import { Pagination } from "@/components/Pagination";
import { PAGE_SIZE, parseCatalogQuery, type SearchParams } from "@/lib/catalog/query";
import { listGames, listPlatforms } from "@/lib/db/catalog-repo";
import { db } from "@/lib/db/client";
import { plural } from "@/lib/format";

export default async function CatalogPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const query = parseCatalogQuery(await searchParams);
  const [{ items, total }, platforms] = await Promise.all([listGames(db(), query), listPlatforms(db())]);
  const filtered = Boolean(query.q || query.platform);
  const pages = Math.ceil(total / PAGE_SIZE);

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-8">
      <header className="flex flex-col gap-1">
        <div className="flex items-baseline justify-between gap-4">
          <h1 className="text-3xl font-bold tracking-tight">
            <Link href="/">Metacritic Games</Link>
          </h1>
          <Link href="/admin" className="text-sm text-zinc-500 hover:underline">
            Мониторинг
          </Link>
        </div>
        <p className="text-sm text-zinc-500">
          Новинки с Metacritic, обновляются каждый час: оценки по платформам и AI-сводки отзывов критиков и игроков.
        </p>
      </header>

      <Filters query={query} platforms={platforms} />

      <p className="text-sm text-zinc-500" aria-live="polite">
        {total > 0
          ? `${filtered ? "Найдено" : "В каталоге"} ${total} ${plural(total, ["игра", "игры", "игр"])}`
          : null}
      </p>

      {items.length > 0 ? (
        <ul className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {items.map((game, i) => (
            <li key={game.slug}>
              <GameCard game={game} eager={i < 5} />
            </li>
          ))}
        </ul>
      ) : (
        <div className="rounded-xl border border-dashed border-zinc-300 p-10 text-center text-zinc-500 dark:border-zinc-700">
          {filtered ? (
            <>
              Ничего не найдено.{" "}
              <Link href="/" className="text-emerald-600 underline">
                Сбросить фильтры
              </Link>
            </>
          ) : query.page > 1 ? (
            <Link href="/" className="text-emerald-600 underline">
              На первую страницу
            </Link>
          ) : (
            "Каталог пока пуст — игры появятся после первого прогона краулера."
          )}
        </div>
      )}

      <Pagination query={query} pages={pages} />
    </main>
  );
}
