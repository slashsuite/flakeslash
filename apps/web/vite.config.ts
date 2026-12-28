import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { buildCommit } from "./src/build-commit.ts";

// The Playwright run keeps its local D1 apart, so it never touches dev data.
const e2e = process.env["FLAKESLASH_E2E"] === "1";

/**
 * Which build this is (`src/auth/stub-guard.ts`): `vite dev` is dev, a `CLOUDFLARE_ENV=e2e` build
 * is the test build, and any other is production, which refuses to start pointed off GitHub.
 */
function buildKind(command: "serve" | "build"): string {
  if (command === "serve") return "dev";
  return process.env["CLOUDFLARE_ENV"] === "e2e" ? "test" : "production";
}

export default defineConfig(({ command }) => ({
  // The commit is worked out here, at build time, so the Worker never runs git. `vite dev` has no build
  // commit to name, and a build with neither git nor BUILD_COMMIT fails loudly.
  define: {
    FLAKESLASH_BUILD_KIND: JSON.stringify(buildKind(command)),
    FLAKESLASH_BUILD_COMMIT: JSON.stringify(command === "build" ? buildCommit() : "dev"),
  },
  environments: { ssr: { build: { sourcemap: true } } },
  resolve: { tsconfigPaths: true },
  plugins: [
    cloudflare({
      viteEnvironment: { name: "ssr" },
      persistState: e2e ? { path: ".wrangler/e2e" } : true,
      // The plugin probes for a free debugger port starting at 9229 and two runs probing at once
      // both get it (EADDRINUSE). Nothing in e2e attaches a debugger.
      ...(e2e ? { inspectorPort: false } : {}),
    }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
}));
