# Deploying the dashboard

The dashboard (`apps/web`) is one Cloudflare Worker with a D1 database and two cron triggers: the
scan, a batch every 10 minutes, and the daily expiry. These steps deploy your own copy. Run every command from `apps/web`
after `bun install` at the repo root.

## Credentials

The cf CLI and Wrangler read two variables from the environment. No `wrangler login` is needed:

```bash
export CLOUDFLARE_API_TOKEN=...   # can edit Workers, D1 and the zone's routes, and read Workers Observability
export CLOUDFLARE_ACCOUNT_ID=...
```

Keep both out of the tree: set them from your password manager or a file outside the repo.

## 1. The database

```bash
bunx wrangler d1 create flakeslash
```

Put the id it prints in `cloudflare.config.ts`, in the production `bindings.d1` id.
Also update the top-level `database_id` in `wrangler.d1.json`. This file keeps the Drizzle migration directory, provides Wrangler types and records the deployment contract checked after each Vite build. Keep its production values in sync when changing the App, domain or schedules.
Leave the one under `env.e2e` alone: the browser tests use a local database.

## 2. The GitHub App

Sign-in is the App's user authorization, and the scan uses its installation tokens. The App needs no
webhook. Register it on GitHub (Settings, Developer settings, GitHub Apps), or through GitHub's
[manifest flow](https://docs.github.com/en/apps/sharing-github-apps/registering-a-github-app-from-a-manifest)
with this manifest, where `<host>` is your dashboard's hostname:

```json
{
  "name": "FlakeSlash",
  "url": "https://<host>",
  "callback_urls": ["https://<host>/auth/github/callback"],
  "request_oauth_on_install": false,
  "hook_attributes": { "url": "https://<host>/", "active": false },
  "public": false,
  "default_permissions": {
    "actions": "read",
    "contents": "read",
    "checks": "write",
    "metadata": "read",
    "pull_requests": "read",
    "members": "read"
  }
}
```

An App name is unique on GitHub, so pick another if that one is taken. `public: false` keeps the App
installable on its owner's account only.

Put the App's id in `GITHUB_APP_ID` and its client id in `GITHUB_APP_CLIENT_ID`, both under the
Worker `env` of `cloudflare.config.ts`. They are public values.

## 3. The domain

Add the hostname to `cloudflare.config.ts` as a custom domain:

```ts
domains: e2e ? [] : ["<host>"],
```

The zone must be on the same Cloudflare account. Cloudflare creates the DNS record and the
certificate on the first deploy and owns both. Do not add a record for the hostname yourself: the
deploy then fails with "hostname already has a DNS record".

## 4. The secrets

`cloudflare.config.ts` declares three required `bindings.secret()` entries. Set them first: `wrangler secret put` reads each value from stdin,
and offers to create the Worker when it does not exist yet.

```bash
bunx wrangler secret put --config wrangler.d1.json GITHUB_APP_CLIENT_SECRET   # the App's client secret
bunx wrangler secret put --config wrangler.d1.json GITHUB_APP_PRIVATE_KEY     # the App's private key, the whole PEM
openssl rand -base64 32 | bunx wrangler secret put --config wrangler.d1.json TOKEN_KEY
```

`TOKEN_KEY` seals the GitHub tokens a session keeps. Changing it signs everyone out.

## 5. Migrations, then the deploy

Build from a clean checkout with the e2e variables unset. The build verifies the Worker in
`.cloudflare/output` against the deployment contract, including the Worker source map.
For an offline check run `bunx cf deploy --dry-run --prebuilt` after the build. Always rebuild
after browser tests because they leave an isolated test Worker in the same output directory.

```bash
bunx wrangler d1 migrations apply DB --config wrangler.d1.json --remote
bun run build
bunx cf deploy --prebuilt
```

Apply the migrations before every deploy that brings new ones.

## Sizing

The scan's bounds are vars in `cloudflare.config.ts`: `SCAN_REQUEST_BUDGET` (GitHub requests per batch),
`SCAN_REPOS_PER_BATCH`, and `SCAN_D1_CAP` (D1 statements per batch, 950 when unset). The values in the
repo are sized for Cloudflare's Workers Paid plan: 200 GitHub requests, 20 repos and 950 D1 statements
a batch, within 10,000 subrequests and 1,000 D1 queries per invocation (a batch of statements is one
query). `src/scan/hourly-bounds.test.ts` measures a batch at whatever the file says, so change the
values and the test together.

Every batch first lists the App's installations, with two GitHub requests and two D1 statements for
each one, before any repo is scanned. An App installed on very many accounts therefore spends the
whole budget on discovery: past about 99 installations no repo is scanned.

Each batch also writes its own time and outcome to D1 (one statement, one row), and one more
statement for each repo whose scan failed and each installation it skipped. The home page reads them
for the notices below.

## Checking it

After each production deploy, check the live commit from `apps/web` in the repo checkout you deployed:

```bash
SMOKE_BASE_URL=https://<host> SMOKE_EXPECT_COMMIT=$(git rev-parse HEAD) bun run test:smoke
```

Without `SMOKE_BASE_URL` there is no `smoke` project, so the script fails at once instead of testing a local build.

The home page's hidden `build-commit` meta has to name that commit. The smoke retries for two minutes while
the edge catches up. A failure names the commit the page carries. Use the deployed sha if it differs from HEAD.

Open `https://<host>`: it renders signed out. Sign in with GitHub and install the App on a few repos.
Each batch (one every 10 minutes) scans a few repos, the one scanned longest ago first, so the catalogue fills over
the next hours, and a long history takes several batches per repo. Workers Logs (on, through `observability`) show each
batch's line, and any `exceededCpu` or D1 limit error. The page itself says when a scan has gone
wrong: see the next section.

To look for `exceededCpu` after a deploy without the dashboard, query Workers Logs through the API.
The token needs the Workers Observability Read permission. This reads the last 24 hours:

```bash
TO=$(($(date +%s) * 1000)); FROM=$((TO - 86400000))
curl -s -X POST "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/workers/observability/telemetry/query" \
  -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" -H 'Content-Type: application/json' \
  -d '{"queryId":"exceeded-cpu","view":"events","limit":100,"timeframe":{"from":'$FROM',"to":'$TO'},
       "parameters":{"filters":[
         {"key":"$metadata.service","operation":"eq","type":"string","value":"flakeslash-web"},
         {"key":"$workers.outcome","operation":"eq","type":"string","value":"exceededCpu"}]}}' \
  | jq '.result.events.events | length'
```

Set `FROM` to the deploy time to check only the new version. Any count above 0 is a batch that ran out of CPU.
Drop the `$workers.outcome` filter to see that the query reads the Worker's events at all.

## When scanning goes wrong

The home page says under each organisation's heading when it was last scanned, and adds a notice
when something stops its scan. A notice above every organisation covers the scan as a whole. Each
notice clears itself on the next batch that gets past the problem. Workers Logs hold the line each
one comes from.

**"FlakeSlash cannot read Actions in <repo>[, +N more]. Give the App Actions read access."**
GitHub refused the App the repo's Actions history (a 403 or 404). In the App's settings (Settings,
Developer settings, GitHub Apps, the App, Permissions & events), set Actions to Read-only and save.
GitHub then asks each installation's owner to accept the new permission: open the installation
(the account's Settings, Applications, Installed GitHub Apps, Configure) and accept it there. Until
the owner accepts, the installation keeps its old permissions.

**"Scanning <repo> failed on its last try."** The scan of that repo stopped for another reason, such
as an outage at GitHub or a log it could not read. The batch carries on with the other repos, and the
repo is tried again in a later batch. Look in Workers Logs for `scan of <repo> failed:`, which names the
error. A notice that stays through several batches is a bug worth reporting with that line.

**"The GitHub App installation is suspended."** The account's owner, or GitHub, suspended the
installation, and the scan skips it. Unsuspend it from the installation's page (the account's
Settings, Applications, Installed GitHub Apps, Configure).

**"FlakeSlash could not get a token for this installation; it may have been removed."** GitHub
listed the installation but answered 401 or 404 for its token, or its repo list. Look in Workers Logs for
`skipped installation <id>`. If the App was uninstalled or the installation is broken, install the
App on the account again. A private key that no longer matches the App fails every installation at
once: generate a new key in the App's settings and set it again with
`bunx wrangler secret put --config wrangler.d1.json GITHUB_APP_PRIVATE_KEY`.

**"GitHub refused FlakeSlash access to this installation. Check the App's permissions."** GitHub
answered 403 for the installation's token or its repo list, and not as a rate limit: usually
"Resource not accessible by integration", a permission the App lacks or the owner has not accepted.
Look in Workers Logs for `skipped installation <id>`, which names the request. Check the App's
permissions in its settings (Permissions & events), then accept any pending change on the
installation's page (the account's Settings, Applications, Installed GitHub Apps, Configure).

**"Last scanned <time>." keeps getting older, with no notice under it.** Batches still run, but
GitHub no longer lists the App's installation on that account: the App was uninstalled, so the
organisation's repos get no token and are not scanned. Install the App on the account again.

**"Scanning has not run since <time>."** No batch has run for more than 30 minutes, while one should
run every 10. Check that the Worker still has its cron triggers (the dashboard's Worker, Settings,
Triggers, or `triggers.scheduled` in `cloudflare.config.ts`, then deploy), and read Workers Logs around that
time for an `exceededCpu` error, `the GitHub App is not configured` or `the hourly scan failed:`.

**"The last scan could not run."** The last batch ran but could not list the App's installations,
or stopped on an error. Workers Logs show `could not list the App's installations:` or
`the hourly scan failed:` with the cause. A refused listing usually means `GITHUB_APP_ID` or
`GITHUB_APP_PRIVATE_KEY` does not match the App, or GitHub was down.
