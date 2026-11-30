import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Separate from vite.config.ts so tests do not boot the Start and Cloudflare plugins.
export default defineConfig({
  resolve: { alias: { "#": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    // Bun has no `channel.unref` on a child process, so vitest 5.1.1+ cannot start a forks worker under it.
    pool: "threads",
    include: ["src/**/*.test.{ts,tsx}"],
    globalSetup: ["../../scripts/test-tmp-scope.ts"],
  },
});
