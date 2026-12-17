import Image from "next/image";
import type { LetsPlay } from "@/lib/db/schema";
import { formatDateTime } from "@/lib/format";

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const views = new Intl.NumberFormat("ru-RU", { notation: "compact", maximumFractionDigits: 1 });

function duration(seconds: number | null | undefined): string | null {
  if (!seconds) return null;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return h > 0 ? `${h} ч ${m} мин` : `${m} мин`;
}

const NOTE: Record<Exclude<LetsPlay["status"], "ok">, string> = {
  not_found: "Подходящего летсплея на YouTube пока не нашлось — проверим снова через несколько дней.",
  no_transcript: "Видео нашлось, но разобрать его пока не удалось — попробуем ещё раз позже.",
  error: "Не удалось проверить YouTube — повторим при следующем прогоне.",
};

export function LetsPlayBlock({ letsplay }: { letsplay: LetsPlay | null }) {
  // URLs are rebuilt from a validated id instead of trusting the stored string.
  const videoId = letsplay?.videoId && VIDEO_ID.test(letsplay.videoId) ? letsplay.videoId : null;
  const url = videoId ? `https://www.youtube.com/watch?v=${videoId}` : null;

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold">Летсплей на YouTube</h2>
      {!letsplay ? (
        <p className="text-sm text-zinc-500">Летсплей ещё не искали — он появится после одного из следующих прогонов.</p>
      ) : (
        <div className="flex flex-col gap-4 rounded-xl border border-zinc-200 p-5 sm:flex-row dark:border-zinc-800">
          {url && videoId && (
            <a href={url} target="_blank" rel="noopener noreferrer" className="group relative block aspect-video w-full shrink-0 overflow-hidden rounded-lg bg-zinc-900 sm:w-72">
              <Image src={`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`} alt="" fill sizes="(min-width: 640px) 288px, 100vw" className="object-cover opacity-90 group-hover:opacity-100" />
              <span aria-hidden className="absolute inset-0 m-auto flex h-12 w-12 items-center justify-center rounded-full bg-black/60 text-xl text-white">
                ▶
              </span>
            </a>
          )}
          <div className="flex min-w-0 flex-col gap-2">
            {url && letsplay.title && (
              <a href={url} target="_blank" rel="noopener noreferrer" className="font-semibold hover:underline">
                {letsplay.title}
              </a>
            )}
            {url && (
              <p className="text-xs text-zinc-500">
                {[letsplay.channel, letsplay.views != null && `${views.format(letsplay.views)} просмотров`, duration(letsplay.durationSeconds)]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
            {letsplay.status === "ok" && letsplay.conclusion ? (
              <>
                <p className="text-sm leading-relaxed whitespace-pre-line">{letsplay.conclusion}</p>
                <p className="text-xs text-zinc-500">
                  {letsplay.source === "video" ? "Заключение по первым минутам видео (Gemini смотрел ролик)" : "Заключение по субтитрам ролика"} ·{" "}
                  {formatDateTime(letsplay.checkedAt)}
                </p>
              </>
            ) : (
              <p className="text-sm text-zinc-500">{letsplay.status === "ok" ? NOTE.no_transcript : NOTE[letsplay.status]}</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
