import Link from "next/link";
import { catalogHref, type CatalogQuery } from "@/lib/catalog/query";

const link = "rounded-lg border border-zinc-300 px-4 py-2 text-sm hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900";

export function Pagination({ query, pages }: { query: CatalogQuery; pages: number }) {
  if (pages <= 1) return null;
  return (
    <nav aria-label="Страницы" className="flex items-center justify-center gap-3">
      {query.page > 1 ? (
        <Link href={catalogHref(query, { page: query.page - 1 })} className={link} rel="prev">
          ← Назад
        </Link>
      ) : (
        <span className={`${link} pointer-events-none opacity-40`}>← Назад</span>
      )}
      <span className="text-sm tabular-nums text-zinc-500">
        {query.page} из {pages}
      </span>
      {query.page < pages ? (
        <Link href={catalogHref(query, { page: query.page + 1 })} className={link} rel="next">
          Вперёд →
        </Link>
      ) : (
        <span className={`${link} pointer-events-none opacity-40`}>Вперёд →</span>
      )}
    </nav>
  );
}
