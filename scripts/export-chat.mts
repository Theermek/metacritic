// Copies this project's Claude Code transcripts (raw JSONL, byte for byte) into chat-logs/:
//   npx tsx scripts/export-chat.mts
// Refuses to write anything if a transcript contains the exact value of a secret from .env.local.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, relative } from "node:path";
import { parse } from "dotenv";

const project = process.cwd().replace(/[/.]/g, "-");
const source = join(homedir(), ".claude", "projects", project);
const target = join(process.cwd(), "chat-logs");
if (!existsSync(source)) throw new Error(`No transcripts at ${source}`);

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "memory" ? [] : walk(path);
    return name.endsWith(".jsonl") ? [path] : [];
  });
const files = walk(source);

const env = existsSync(".env.local") ? parse(readFileSync(".env.local")) : {};
const secrets = Object.entries(env).filter(([key, value]) => value.length >= 12 && /KEY|TOKEN|SECRET|PASSWORD|DATABASE_URL/.test(key));
if (env.DATABASE_URL) {
  const password = new URL(env.DATABASE_URL).password;
  if (password) secrets.push(["DATABASE_URL password", password]);
}

const leaks = files.flatMap((file) => {
  const text = readFileSync(file, "utf8");
  return secrets.filter(([, value]) => text.includes(value)).map(([key]) => `${relative(source, file)}: ${key}`);
});
if (leaks.length > 0) {
  console.error(`Secret values found, nothing exported:\n${leaks.join("\n")}`);
  process.exit(1);
}

mkdirSync(target, { recursive: true });
for (const file of files) {
  const rel = relative(source, file);
  // Subagent transcripts keep their session folder so they stay next to the parent session.
  const dest = join(target, rel.includes("/") ? rel : basename(rel));
  mkdirSync(join(dest, ".."), { recursive: true });
  copyFileSync(file, dest);
  console.log(`${rel} → ${relative(process.cwd(), dest)} (${(statSync(dest).size / 1e6).toFixed(1)} MB)`);
}
console.log(`Checked ${secrets.length} secrets in ${files.length} transcripts: clean.`);
