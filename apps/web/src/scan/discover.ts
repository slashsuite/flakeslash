/**
 * Discovery: the App's installations become `organisations` rows, the repos each one covers become
 * `repos` rows, and each live installation gets a token for this batch.
 */
import type { BatchDb } from "#/db/d1-store.ts";
import { runBatch as runStatements, type Statement } from "#/db/d1-store-shared.ts";
import type { Db } from "#/db/db.ts";
import { organisations, repos } from "#/db/schema.ts";
import { GithubError, type GithubApp, type Installation } from "#/github/app.ts";
import { markInstallation, type InstallError } from "./health.ts";

/** D1 refuses a statement with more bound parameters than 100; a repos row binds 4. */
const REPOS_PER_INSERT = 20;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Why GitHub itself refused the installation, from the error on its token or its repo list: a 401 or
 * 404 is `no-token`, a 403 that is not a rate limit (`GithubError.rateLimited`) is `no-access` (the App lacks a permission). A rate
 * limit (the batch's spent budget answers with one too), a 5xx or a network error says nothing about the
 * installation: null, and nothing is stored.
 */
function refusalOf(error: unknown): InstallError | null {
  if (!(error instanceof GithubError)) return null;
  if (error.status === 401 || error.status === 404) return "no-token";
  if (error.status === 403 && !error.rateLimited) return "no-access";
  return null;
}

function accountType(type: string): "User" | "Organization" | null {
  return type === "User" || type === "Organization" ? type : null;
}

/**
 * The statements that record one installation: its account, its login refreshed when it was renamed and
 * `created_at` kept from first sight, then each repo not yet held. A repo that left the installation is
 * not deleted.
 */
function installationStatements(
  db: Db,
  account: { id: number; login: string; type: "User" | "Organization" },
  names: string[],
  at: string,
): Statement[] {
  const { id: orgId, type } = account;
  const login = account.login.toLowerCase();
  const rows = names.map((name) => ({ orgId, name: name.toLowerCase(), addedAt: at }));
  const statements: Statement[] = [
    db
      .insert(organisations)
      .values({ id: orgId, login, type, createdAt: at })
      .onConflictDoUpdate({
        target: organisations.id,
        set: { login, type, installError: null, installErrorAt: null },
      }),
  ];
  for (let from = 0; from < rows.length; from += REPOS_PER_INSERT) {
    statements.push(
      db
        .insert(repos)
        .values(rows.slice(from, from + REPOS_PER_INSERT))
        .onConflictDoNothing({ target: [repos.orgId, repos.name] }),
    );
  }
  return statements;
}

/**
 * Stores why the batch skipped an installation on its organisation's row, when there is one. Best
 * effort: a D1 failure here is logged, and the batch goes on to the next installation.
 */
async function markSkipped(
  db: BatchDb,
  orgId: number,
  error: InstallError,
  { at, log }: { at: string; log: (line: string) => void },
) {
  try {
    const q: Db = db;
    await markInstallation(q, orgId, error, at);
  } catch (stored) {
    log(
      `could not record why the installation of account ${orgId} was skipped: ${message(stored)}`,
    );
  }
}

/**
 * Mints a token for one installation, lists its repos, and writes the account and the repos as one
 * batch. Returns the token, or null when the installation is skipped this batch (each skip is logged,
 * and a suspended one, or one GitHub refuses a token or its repo list (`refusalOf`), is stored as its
 * organisation's `install_error`).
 */
async function discoverOne(
  db: BatchDb,
  app: GithubApp,
  installation: Installation,
  { at, log }: { at: string; log: (line: string) => void },
): Promise<string | null> {
  const { login } = installation.account;
  if (installation.suspended) {
    log(`skipped installation ${installation.id} (${login}): suspended`);
    await markSkipped(db, installation.account.id, "suspended", { at, log });
    return null;
  }
  const type = accountType(installation.account.type);
  if (type === null) {
    log(`skipped installation ${installation.id} (${login}): a ${installation.account.type}`);
    return null;
  }
  let token: string;
  let names: string[];
  try {
    token = await app.installationToken(installation.id);
    names = await app.installationRepos(token);
  } catch (error) {
    log(`skipped installation ${installation.id} (${login}): ${message(error)}`);
    const refusal = refusalOf(error);
    if (refusal !== null) await markSkipped(db, installation.account.id, refusal, { at, log });
    return null;
  }
  try {
    const q: Db = db;
    const account = { ...installation.account, type };
    await runStatements(db, installationStatements(q, account, names, at));
    return token;
  } catch (error) {
    log(`skipped installation ${installation.id} (${login}): ${message(error)}`);
    return null;
  }
}

/**
 * Walks every installation of the App: a token per live one, keyed by its account's id (the
 * organisation's id). Null when the installations could not be listed: the batch then ends.
 */
export async function discover(
  db: BatchDb,
  app: GithubApp,
  options: { at: string; log: (line: string) => void },
): Promise<Map<number, string> | null> {
  let installations: Installation[];
  try {
    installations = await app.installations();
  } catch (error) {
    options.log(`could not list the App's installations: ${message(error)}`);
    return null;
  }
  // One installation at a time, in order: each spends GitHub requests and D1 statements.
  const tokens = new Map<number, string>();
  await installations.reduce(async (before, installation) => {
    await before;
    const token = await discoverOne(db, app, installation, options);
    if (token !== null) tokens.set(installation.account.id, token);
  }, Promise.resolve());
  return tokens;
}
