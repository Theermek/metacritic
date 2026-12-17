"use client";

// Error details stay in server logs; the UI only offers a retry.
export default function Error({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto flex max-w-xl flex-col items-center gap-4 px-4 py-24 text-center">
      <h1 className="text-2xl font-bold">Что-то пошло не так</h1>
      <p className="text-zinc-500">Не удалось загрузить данные. Попробуйте ещё раз через минуту.</p>
      <button onClick={reset} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700">
        Повторить
      </button>
    </main>
  );
}
