import Link from "next/link";

export default function GameNotFound() {
  return (
    <main className="mx-auto flex max-w-xl flex-col items-center gap-4 px-4 py-24 text-center">
      <h1 className="text-2xl font-bold">Игра не найдена</h1>
      <p className="text-zinc-500">Возможно, её ещё нет в каталоге — он пополняется каждый час.</p>
      <Link href="/" className="text-emerald-600 underline">
        Ко всем играм
      </Link>
    </main>
  );
}
