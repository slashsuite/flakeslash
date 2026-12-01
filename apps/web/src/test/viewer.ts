import type { Viewer } from "#/auth/viewer.ts";
import { organisations } from "#/db/schema.ts";
import { testDb } from "#/db/test-db.ts";
import { createSession, sessionUser, signInGithubUser } from "#/db/users.ts";
import { TEST_TOKEN_KEY, config, tokens } from "#/test/github-fetch.ts";

/** A signed-in person, Ada, with a member organisation (acme) and her own account. Test values only. */
export const ADA = 7;
export const ACME = 101;
export const ADA_ORG = ADA;
export const NOW = "2026-11-15T00:00:00Z";

/** GitHub's answer to `GET /repos/{repo}` for a person with these permissions. */
export const perms = (pull: boolean, push: boolean, admin = false) => ({
  body: { permissions: { pull, push, admin } },
});
export const notFound = () => ({ status: 404, body: { message: "Not Found" } });

export async function viewer(): Promise<Viewer> {
  const db = testDb();
  await db.insert(organisations).values([
    { id: ACME, login: "acme", type: "Organization", createdAt: NOW },
    { id: ADA_ORG, login: "ada", type: "User", createdAt: NOW },
  ]);
  const user = await signInGithubUser(db, {
    githubId: ADA,
    login: "ada",
    name: null,
    avatarUrl: null,
  });
  const store = { db, tokenKey: TEST_TOKEN_KEY };
  const cookie = await createSession(store, ADA, tokens(new Date(), 8 * 60 * 60 * 1000));
  const session = await sessionUser(store, cookie);
  if (!session) throw new Error("no session");
  return { user, db, sessionId: session.id, apiBase: config.apiBase, accessToken: "ghu_ada" };
}
