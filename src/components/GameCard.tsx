import Link from "next/link";
import type { GameListItem } from "@/lib/db/catalog-repo";
import { formatDate } from "@/lib/format";
import { Cover } from "./Cover";
import { ScoreBadge } from "./ScoreBadge";

const MAX_PLATFORMS = 3;

export function GameCard({ game, eager }: { game: GameListItem; eager?: boolean }) {
  const extra = game.platforms.length - MAX_PLATFORMS;
  return (
    <Link
      href={`/games/${game.slug}`}
      className="group flex flex-col gap-3 rounded-xl p-2 transition-colors hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-emerald-600 dark:hover:bg-zinc-900"
    >
      <Cover
        src={game.coverUrl}
        title={game.title}
        eager={eager}
        sizes="(min-width: 1024px) 220px, (min-width: 640px) 30vw, 45vw"
      />
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="line-clamp-2 font-semibold leading-snug group-hover:underline">{game.title}</h2>
          <p className="mt-1 text-xs text-zinc-500">{formatDate(game.releaseDate) ?? "Дата неизвестна"}</p>
          <p className="mt-1 truncate text-xs text-zinc-500">
            {game.platforms
              .slice(0, MAX_PLATFORMS)
              .map((p) => p.name)
              .join(" · ")}
            {extra > 0 && ` +${extra}`}
          </p>
        </div>
        <div className="flex flex-col items-center gap-1">
          <ScoreBadge kind="metascore" value={game.metascore} />
          <ScoreBadge kind="userscore" value={game.userscore} />
        </div>
      </div>
    </Link>
  );
}
