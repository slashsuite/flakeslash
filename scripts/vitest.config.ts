import { defineConfig } from "vitest/config";

// Runs under the Bun runtime (`bun --bun vitest`): the sync test reads ci.yml with Bun.YAML.
export default defineConfig({
  test: {
    environment: "node",
    // Bun has no `channel.unref` on a child process, so vitest 5.1.1+ cannot start a forks worker under it.
    pool: "threads",
    include: ["test/**/*.test.ts"],
    globalSetup: ["./test-tmp-scope.ts"],
  },
});
