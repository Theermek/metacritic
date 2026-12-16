import { neon } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import { env } from "@/lib/env";
import * as schema from "./schema";

export type Db = NeonHttpDatabase<typeof schema>;

let cached: Db | undefined;

/** HTTP driver: stateless, fits serverless functions; use `db().batch()` for atomic multi-statement writes. */
export function db(): Db {
  cached ??= drizzle({ client: neon(env().DATABASE_URL), schema });
  return cached;
}
