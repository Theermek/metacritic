import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // DB integration tests share global state (the single-running-run lock) — run files one by one.
    fileParallelism: process.env.RUN_DB_TESTS !== "1",
  },
});
