import Image from "next/image";

/** `eager`: above-the-fold covers (first catalog row, the card's main cover) — the LCP image. */
type Props = { src: string | null; title: string; sizes: string; eager?: boolean; className?: string };

/** Game cover (Metacritic CDN, whitelisted in next.config) or a letter placeholder. */
export function Cover({ src, title, sizes, eager, className = "" }: Props) {
  return (
    <div className={`relative aspect-[3/4] overflow-hidden rounded-lg bg-zinc-200 dark:bg-zinc-800 ${className}`}>
      {src ? (
        <Image
          src={src}
          alt={`Обложка ${title}`}
          fill
          sizes={sizes}
          {...(eager && { loading: "eager" as const, fetchPriority: "high" as const })}
          className="object-cover"
        />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center text-5xl font-bold text-zinc-400 dark:text-zinc-600">
          {title.trim().charAt(0).toUpperCase() || "?"}
        </span>
      )}
    </div>
  );
}
