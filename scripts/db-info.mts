import { config } from "dotenv";
import { neon } from "@neondatabase/serverless";
config({ path: ".env.local", quiet: true });
const sql = neon(process.env.DATABASE_URL!);
console.log(await sql`select version(), current_database() as db`);
console.log(await sql`select table_schema, table_name from information_schema.tables where table_schema not in ('pg_catalog','information_schema') order by 1,2`);
console.log(await sql`select name, default_version, installed_version from pg_available_extensions where name in ('pg_trgm','vector')`);
