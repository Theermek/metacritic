const block = "animate-pulse rounded bg-zinc-200 dark:bg-zinc-800";

export default function GameLoading() {
  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-10 px-4 py-8" aria-busy="true">
      <div className={`${block} h-4 w-24`} />
      <div className="grid gap-6 sm:grid-cols-[220px_1fr]">
        <div className={`${block} aspect-[3/4] w-40 rounded-lg sm:w-full`} />
        <div className="flex flex-col gap-4">
          <div className={`${block} h-9 w-2/3`} />
          <div className="flex gap-6">
            <div className={`${block} h-14 w-14`} />
            <div className={`${block} h-14 w-14 rounded-full`} />
          </div>
          <div className={`${block} h-24 w-full max-w-md`} />
        </div>
      </div>
      <div className={`${block} h-32 w-full max-w-3xl`} />
    </main>
  );
}
