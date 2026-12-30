# FlakeSlash

## The gate

From the worktree root, run [gate.json](gate.json) in order with its environment settings. Fix failures without disabling checks. Also run `bun run build` and `bun run test:e2e`. If Chromium is missing, run `bunx playwright install chromium-headless-shell` from `apps/web`.

After web e2e, restore the production build with `bunx moon run web:build --force`. For web changes, then run `bunx cf deploy --dry-run --prebuilt` from `apps/web`.

Keep Moon on system tools with automatic installs disabled. Declare dependencies in each importing package. Exclude generated files from formatting. Use `scripts/test-tmp-scope.ts` for new test projects and `$TMPDIR` for scratch. Include an issue reference in TODOs.

Only main push CI may write to the Moon remote cache. Use read-only cache access locally and in PR CI.

Use `bun run audit` to check dependency advisories. The [scheduled audit](.github/workflows/audit.yml) runs separately on main and does not gate PRs.

## Visual check

Preserve desktop and phone home snapshots and the CI PixelSlash upload. Compare PR shots against their base and upload main as the baseline. Skip upload when secrets are absent and report a skipped capture when the manifest is absent.

## Cloudflare, domains and publishing are human steps

For scan changes, follow [Sizing](docs/deploying.md#sizing). Verify the 200 GitHub requests, 20 repos and 950 D1 statements per batch against Workers Paid limits of 10,000 subrequests, 1,000 D1 queries and 30 seconds of CPU per invocation. Include discovery overhead and count every D1 statement against the batch cap. Quantify added D1 writes per scan in the PR. Check CPU and subrequests in Workers Logs after deploy.

Follow the [deployment](docs/deploying.md) and [npm release](docs/releasing.md) procedures. Deploys, new routes, plan or billing changes and npm publishing require maintainer approval. Use environment credentials and Worker secret bindings. Leave the dashboard’s DNS record and certificate to Cloudflare. Any other DNS changes in the live zone must be additive.

## Landing

Land through a PR, never by pushing to main. Rebase onto current `origin/main` before pushing. Use the [Conventional Commit types](CONTRIBUTING.md#pull-requests) with an area scope and retain the subject on squash. Stage all intended files explicitly or with `git add -A`. Omit AI attribution and `Co-Authored-By` trailers from commits and PRs.

When changing product behavior, hosting or licensing, update [FACTS.md](FACTS.md) and bump its “Checked against” line in the same PR.

## Invariants

1. CLI exits are 0 for success, 1 for runtime failure and 2 for usage errors.
2. Write CLI output through `process.stdout` and `process.stderr`.
3. Compose app UI from `@slashsuite/ui-react`. File reusable gaps in uislash. Keep the Catppuccin credit in each `styles.css`.
4. Read secrets from the environment and keep them out of the tree.
5. Keep migrations additive. Run `bun run db:generate` from `apps/web` to generate the SQL and metadata together.
