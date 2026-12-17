"use server";

import { cookies } from "next/headers";
import { ADMIN_COOKIE, createSession, SESSION_TTL_SECONDS } from "@/lib/admin-session";
import { safeEqual } from "@/lib/auth";
import { env } from "@/lib/env";
import { triggerCrawl } from "@/lib/pipeline/trigger";
import { isAdmin } from "./session";

export type ActionState = { ok: boolean; message: string } | null;

const FAILED_LOGIN_DELAY_MS = 700;

// Server Actions are POST-only and Next checks Origin against Host, so these can't be triggered cross-site.
export async function login(_prev: ActionState, form: FormData): Promise<ActionState> {
  const token = form.get("token");
  if (typeof token !== "string" || !safeEqual(token.trim(), env().ADMIN_TOKEN)) {
    await new Promise((resolve) => setTimeout(resolve, FAILED_LOGIN_DELAY_MS)); // slows down guessing
    return { ok: false, message: "Неверный токен" };
  }
  (await cookies()).set(ADMIN_COOKIE, createSession(env().ADMIN_TOKEN), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/admin",
    maxAge: SESSION_TTL_SECONDS,
  });
  return { ok: true, message: "Вход выполнен" };
}

export async function logout(): Promise<void> {
  (await cookies()).delete({ name: ADMIN_COOKIE, path: "/admin" });
}

export async function runNow(_prev: ActionState): Promise<ActionState> {
  if (!(await isAdmin())) return { ok: false, message: "Сессия истекла — войдите снова" };
  try {
    const result = await triggerCrawl("manual");
    return result.status === "started"
      ? { ok: true, message: `Прогон #${result.runId} запущен` }
      : { ok: false, message: `Уже идёт прогон #${result.runId}` };
  } catch (error) {
    console.error("Manual run failed to start", error);
    return { ok: false, message: "Не удалось запустить прогон, подробности в логах сервера" };
  }
}
