# Testing

Tests have layers; a behaviour is proved at the lowest layer that can prove it.

| Layer | Where | Runs with |
| --- | --- | --- |
| Unit | `packages/*/test/`, `apps/*/src/**/*.test.ts` | `bun run test` (Vitest under Bun) |
| Integration | `apps/web/src/db/test-db.test.ts`: the real migrations on an in-memory SQLite | `bun run test` |
| e2e | `apps/web/e2e/` (Playwright, against the local production build in workerd, on a desktop and a phone project, both Chromium) | `bunx moon run web:test-e2e` |
| Smoke | `apps/web/e2e/smoke.spec.ts`, against the deployed host only, after a deploy | `bun run test:smoke` in `apps/web` (`docs/deploying.md`) |

Every project's tests go through `scripts/test-tmp-scope.ts`, so a run cannot fill `/tmp`.
No test uses the live network or a real Cloudflare account.
