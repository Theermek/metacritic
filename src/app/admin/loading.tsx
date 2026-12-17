export default function AdminLoading() {
  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-8" aria-busy="true">
      <div className="h-9 w-72 animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl bg-zinc-200 dark:bg-zinc-800" />
        ))}
      </div>
    </main>
  );
}
