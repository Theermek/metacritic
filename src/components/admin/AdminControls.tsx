"use client";

import { useActionState, useEffect } from "react";
import { login, logout, runNow, type ActionState } from "@/app/admin/actions";

const button =
  "h-10 rounded-lg px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-50";

function Message({ state }: { state: ActionState }) {
  if (!state) return null;
  return (
    <p role="status" className={`text-sm ${state.ok ? "text-emerald-600" : "text-rose-600"}`}>
      {state.message}
    </p>
  );
}

/** "Run now" for a signed-in admin; `onStarted` makes the monitor refresh right away. */
export function RunControls({ running, onStarted }: { running: boolean; onStarted: () => void }) {
  const [state, action, pending] = useActionState(runNow, null);
  useEffect(() => {
    if (state) onStarted();
  }, [state, onStarted]);

  return (
    <div className="flex flex-wrap items-center gap-3">
      <form action={action}>
        <button type="submit" disabled={pending || running} className={`${button} bg-emerald-600 text-white hover:bg-emerald-700`}>
          {pending ? "Запускаем…" : running ? "Прогон идёт…" : "Запустить сейчас"}
        </button>
      </form>
      <form action={logout}>
        <button type="submit" className={`${button} border border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900`}>
          Выйти
        </button>
      </form>
      <Message state={state} />
    </div>
  );
}

export function LoginForm() {
  const [state, action, pending] = useActionState(login, null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <label className="flex flex-col gap-1 text-xs text-zinc-500">
        Токен администратора (ADMIN_TOKEN)
        <input
          type="password"
          name="token"
          required
          autoComplete="current-password"
          className="h-10 w-72 rounded-lg border border-zinc-300 bg-white px-3 text-sm text-zinc-900 focus:outline-2 focus:outline-emerald-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        />
      </label>
      <button type="submit" disabled={pending} className={`${button} bg-zinc-900 text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300`}>
        {pending ? "Проверяем…" : "Войти"}
      </button>
      <Message state={state} />
    </form>
  );
}
