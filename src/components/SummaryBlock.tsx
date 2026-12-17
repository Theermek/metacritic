import type { ReviewSummary } from "@/lib/db/schema";
import { formatDateTime, plural } from "@/lib/format";

type Props = { title: string; summary: ReviewSummary | null };

function List({ heading, items, marker }: { heading: string; items: string[]; marker: string }) {
  if (items.length === 0) return null;
  return (
    <div>
      <h4 className="mb-1 text-sm font-semibold">{heading}</h4>
      <ul className="flex flex-col gap-1 text-sm">
        {items.map((item, i) => (
          <li key={i} className="flex gap-2">
            <span aria-hidden className="shrink-0">
              {marker}
            </span>
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SummaryBlock({ title, summary }: Props) {
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
      <h3 className="text-lg font-semibold">{title}</h3>
      {!summary ? (
        <p className="text-sm text-zinc-500">Сводка ещё не готова.</p>
      ) : summary.status === "no_reviews" ? (
        <p className="text-sm text-zinc-500">Отзывов пока нет.</p>
      ) : (
        <>
          {summary.summary && <p className="text-sm leading-relaxed">{summary.summary}</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            <List heading="Нравится" items={summary.likes} marker="👍" />
            <List heading="Не нравится" items={summary.dislikes} marker="👎" />
          </div>
          <p className="text-xs text-zinc-500">
            По {summary.reviewsAnalyzed} {plural(summary.reviewsAnalyzed, ["отзыву", "отзывам", "отзывам"])} · обновлено{" "}
            {formatDateTime(summary.generatedAt)}
          </p>
        </>
      )}
    </section>
  );
}
