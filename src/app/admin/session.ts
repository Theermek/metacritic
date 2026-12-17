// Server-only: reads the request cookies.
import { cookies } from "next/headers";
import { ADMIN_COOKIE, isValidSession } from "@/lib/admin-session";
import { env } from "@/lib/env";

export async function isAdmin(): Promise<boolean> {
  return isValidSession((await cookies()).get(ADMIN_COOKIE)?.value, env().ADMIN_TOKEN);
}
