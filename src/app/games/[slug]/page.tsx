import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Cover } from "@/components/Cover";
import { LetsPlayBlock } from "@/components/LetsPlayBlock";
import { ScoreBadge } from "@/components/ScoreBadge";
import { SummaryBlock } from "@/components/SummaryBlock";
import { getGameBySlug, getSimilarGames, type GameCard } from "@/lib/db/catalog-repo";
import { db } from "@/lib/db/client";
import { isValidSlug } from "@/lib/metacritic/api";
import { formatDate, plural } from "@/lib/format";

type Props = { params: Promise<{ slug: string }> };

/** Shared by generateMetadata and the page: one query per request. */
const loadGame = cache(async (slug: string) => (isValidSlug(slug) ? getGameBySlug(db(), slug) : null));

/** Video thumbnails are rendered through next/image only from the whitelisted JW Player CDN. */
const THUMBNAIL_HOST = "assets-jpcust.jwpsrv.com";
const isThumbnailAllowed = (url: string) => new URL(url).hostname === THUMBNAIL_HOST;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const game = await loadGame((await params).slug);
  return game
    ? { title: `${game.title} — Metacritic Games`, description: game.description?.slice(0, 160) }
    : { title: "Игра не найдена — Metacritic Games" };
}

function Facts({ game }: { game: GameCard }) {
  const rows: Array<[string, string | null]> = [
    ["Дата выхода", formatDate(game.releaseDate)],
    ["Разработчик", game.developers.join(", ") || null],
    ["Издатель", game.publishers.join(", ") || null],
    ["Жанр", game.genres.join(", ") || null],
    ["Серия", game.franchises.join(", ") || null],
    ["Рейтинг", game.rating],
  ];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      {rows
        .filter(([, value]) => value)
        .map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-zinc-500">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
    </dl>
  );
}

function Platforms({ game }: { game: GameCard }) {
  if (game.platforms.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold">Платформы</h2>
      <div className="overflow-x-auto">
        <table className="w-full min-w-md text-left text-sm">
          <thead className="text-xs text-zinc-500">
            <tr className="border-b border-zinc-200 dark:border-zinc-800">
              <th className="py-2 pr-4 font-medium">Платформа</th>
              <th className="py-2 pr-4 font-medium">Metascore</th>
              <th className="py-2 pr-4 font-medium">Оценка игроков</th>
              <th className="py-2 font-medium">Выход</th>
            </tr>
          </thead>
          <tbody>
            {game.platforms.map((p) => (
              <tr key={p.platformSlug} className="border-b border-zinc-100 last:border-0 dark:border-zinc-900">
                <td className="py-2 pr-4 font-medium">{p.platformName}</td>
                <td className="py-2 pr-4">
                  <span className="flex items-center gap-2">
                    <ScoreBadge kind="metascore" value={p.metascore} />
                    {p.criticReviewCount ? (
                      <span className="text-xs text-zinc-500">
                        {p.criticReviewCount} {plural(p.criticReviewCount, ["рецензия", "рецензии", "рецензий"])}
                      </span>
                    ) : null}
                  </span>
                </td>
                <td className="py-2 pr-4">
                  <span className="flex items-center gap-2">
                    <ScoreBadge kind="userscore" value={p.userscore} />
                    {p.userReviewCount ? (
                      <span className="text-xs text-zinc-500">
                        {p.userReviewCount} {plural(p.userReviewCount, ["оценка", "оценки", "оценок"])}
                      </span>
                    ) : null}
                  </span>
                </td>
                <td className="py-2 text-zinc-500">{formatDate(p.releaseDate) ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Video({ game }: { game: GameCard }) {
  const video = game.video;
  if (!video?.embedUrl) return null;
  const title = video.title ?? "Трейлер";
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold">Видео</h2>
      <a
        href={video.embedUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="group relative block aspect-video max-w-2xl overflow-hidden rounded-xl bg-zinc-900"
      >
        {video.thumbnailUrl && isThumbnailAllowed(video.thumbnailUrl) && (
          <Image src={video.thumbnailUrl} alt="" fill sizes="(min-width: 768px) 672px, 100vw" className="object-cover opacity-80 transition-opacity group-hover:opacity-100" />
        )}
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-white">
          <span aria-hidden className="flex h-14 w-14 items-center justify-center rounded-full bg-black/60 text-2xl">
            ▶
          </span>
          <span className="text-sm font-medium drop-shadow">{title}</span>
        </span>
      </a>
    </section>
  );
}

async function Similar({ gameId }: { gameId: number }) {
  const similar = await getSimilarGames(db(), gameId);
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold">Похожие игры</h2>
      {similar.length === 0 ? (
        <p className="text-sm text-zinc-500">Похожих игр в нашем каталоге пока нет.</p>
      ) : (
        <ul className="grid grid-cols-3 gap-3 sm:grid-cols-6">
          {similar.map((s) => (
            <li key={s.slug}>
              <Link href={`/games/${s.slug}`} className="group flex flex-col gap-2">
                <Cover src={s.coverUrl} title={s.title} sizes="(min-width: 640px) 160px, 30vw" />
                <span className="line-clamp-2 text-sm leading-snug group-hover:underline">{s.title}</span>
                <span className="flex gap-1">
                  <ScoreBadge kind="metascore" value={s.metascore} />
                  <ScoreBadge kind="userscore" value={s.userscore} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default async function GamePage({ params }: Props) {
  const game = await loadGame((await params).slug);
  if (!game) notFound();

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-10 px-4 py-8">
      <nav>
        <Link href="/" className="text-sm text-zinc-500 hover:underline">
          ← Все игры
        </Link>
      </nav>

      <header className="grid gap-6 sm:grid-cols-[220px_1fr]">
        <Cover src={game.coverUrl} title={game.title} sizes="220px" eager className="w-40 sm:w-full" />
        <div className="flex flex-col gap-4">
          <h1 className="text-3xl font-bold tracking-tight">{game.title}</h1>
          <div className="flex flex-wrap gap-6">
            <div className="flex items-center gap-3">
              <ScoreBadge kind="metascore" value={game.metascore} size="lg" />
              <span className="text-sm text-zinc-500">
                Metascore
                <br />
                критиков
              </span>
            </div>
            <div className="flex items-center gap-3">
              <ScoreBadge kind="userscore" value={game.userscore} size="lg" />
              <span className="text-sm text-zinc-500">
                Оценка
                <br />
                игроков
              </span>
            </div>
          </div>
          <Facts game={game} />
          <a
            href={`https://www.metacritic.com/game/${game.slug}/`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-emerald-600 hover:underline"
          >
            Страница на Metacritic ↗
          </a>
        </div>
      </header>

      {game.description && (
        <section className="flex max-w-3xl flex-col gap-3">
          <h2 className="text-xl font-semibold">Описание</h2>
          <p className="whitespace-pre-line text-sm leading-relaxed">{game.description}</p>
        </section>
      )}

      <Platforms game={game} />
      <Video game={game} />

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Что говорят об игре</h2>
        <div className="grid gap-4 lg:grid-cols-2">
          <SummaryBlock title="Критики" summary={game.criticSummary} />
          <SummaryBlock title="Игроки" summary={game.userSummary} />
        </div>
      </section>

      <LetsPlayBlock letsplay={game.letsplay} />

      <Similar gameId={game.id} />
    </main>
  );
}
