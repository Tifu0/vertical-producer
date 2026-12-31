import type { DatabaseSync } from "node:sqlite";
import { beforeEach, expect, test } from "vitest";
import {
  accessToken,
  consentPage,
  decrypt,
  encrypt,
  exchangeCode,
  fileSql,
  importKey,
  newKey,
  PublishError,
  type Row,
  redact,
  renew,
  type Sql,
  type TokenStore,
  type Tokens,
} from "../src/index.js";
import { addAccount, at, Clock, DECOY, database, sharedKey } from "./setup.js";

let db: DatabaseSync;
let sql: Sql;
let clock: Clock;
let store: TokenStore;
let asked: string[];
const row = () => db.prepare("SELECT * FROM social_accounts").get() as Row;
const fresh = (n: number): Tokens => ({
  ...{ access: `access-${n}`, refresh: `refresh-${n}` },
  ...{ accessExpiresAt: at(24 * 60 * n).toISOString(), refreshExpiresAt: null },
});
beforeEach(async () => {
  db = database();
  sql = fileSql(db);
  clock = new Clock();
  asked = [];
  const key = await sharedKey;
  store = {
    ...{ sql, key, now: clock.now },
    renew: async (_, refresh) => {
      asked.push(refresh);
      return fresh(asked.length);
    },
  };
});

test("a token is renewed only when it is about to expire, and both are kept", async () => {
  await addAccount(sql, store.key, "tiktok", at(180).toISOString());
  expect(await accessToken(store, "acc_tiktok")).toBe(DECOY);
  expect(asked).toEqual([]);
  clock.advance(61);
  const before = row().refresh_token_enc;
  expect(await accessToken(store, "acc_tiktok")).toBe("access-1");
  expect(row()).toMatchObject({
    prev_refresh_token_enc: before,
    token_version: 2,
    refresh_lease_until: null,
  });
  clock.advance(24 * 60);
  expect(await accessToken(store, "acc_tiktok")).toBe("access-2");
  expect(asked).toEqual([DECOY, "refresh-1"]);
});

test("two processes at once renew only once", async () => {
  await addAccount(sql, store.key, "youtube", at(-1).toISOString());
  const both = await Promise.allSettled([
    accessToken(store, "acc_youtube"),
    accessToken(store, "acc_youtube"),
  ]);
  expect(asked).toHaveLength(1);
  expect(both.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
  expect(await accessToken(store, "acc_youtube")).toBe("access-1");
});

test("a crash before saving is recovered with the token from before", async () => {
  await addAccount(sql, store.key, "tiktok", at(0).toISOString());
  await accessToken(store, "acc_tiktok");
  clock.advance(48 * 60);
  // The platform gives a new token and the process dies: the stored one no longer works.
  const dead = { ...store, renew: () => new Promise<Tokens>(() => {}) };
  void accessToken(dead, "acc_tiktok");
  await new Promise((resolve) => setTimeout(resolve, 5));
  clock.advance(2);
  const tried: string[] = [];
  const picky: TokenStore = {
    ...store,
    renew: async (_, refresh) => {
      tried.push(refresh);
      if (refresh === "refresh-1") throw new PublishError("auth", "invalid_grant");
      return fresh(9);
    },
  };
  expect(await accessToken(picky, "acc_tiktok")).toBe("access-9");
  expect(tried).toEqual(["refresh-1", DECOY]);
});

test("if neither works the account waits for Germán, and a passing failure does not lose a good token", async () => {
  await addAccount(sql, store.key, "instagram", at(60).toISOString());
  const down = { ...store, renew: () => Promise.reject(new PublishError("transient", "down")) };
  expect(await accessToken(down, "acc_instagram")).toBe(DECOY);
  expect(row()).toMatchObject({ status: "active", refresh_lease_until: null });
  const revoked = { ...store, renew: () => Promise.reject(new PublishError("auth", "revoked")) };
  await expect(accessToken(revoked, "acc_instagram")).rejects.toThrow("revoked");
  expect(row().status).toBe("needs_reauth");
  await expect(accessToken(store, "acc_instagram")).rejects.toThrow(/not connected/);
});

test("a token moved to another row, or opened with another key, does not open", async () => {
  const key = await sharedKey;
  const sealed = await encrypt(key, DECOY, "acc_a|access_token");
  expect(sealed).not.toContain(DECOY);
  expect(await decrypt(key, sealed, "acc_a|access_token")).toBe(DECOY);
  await expect(decrypt(key, sealed, "acc_b|access_token")).rejects.toThrow(/cannot be opened/);
  await expect(decrypt(key, sealed, "acc_a|refresh_token")).rejects.toThrow(/cannot be opened/);
  await expect(decrypt(await importKey(newKey()), sealed, "acc_a|access_token")).rejects.toThrow();
  await expect(decrypt(key, DECOY, "acc_a|access_token")).rejects.toThrow(/unknown format/);
});

test("each consent page is different, and TikTok gets its challenge in hexadecimal", async () => {
  const client = { id: "id", secret: "secret" };
  const pages = await Promise.all(
    (["youtube", "youtube", "tiktok"] as const).map((p) => consentPage(p, client, "http://127.0.0.1:1/")),
  );
  expect(new Set(pages.map(({ state }) => state)).size).toBe(3);
  const query = pages.map(({ url }) => new URL(url).searchParams);
  expect(query[0]?.get("code_challenge")).toMatch(/^[\w-]{43}$/);
  expect(query[2]?.get("code_challenge")).toMatch(/^[a-f0-9]{64}$/);
  expect(query[2]?.get("client_key")).toBe("id");
  for (const { url, verifier } of pages) expect(url).not.toMatch(new RegExp(`secret|${verifier}`));
});

test("a consent without a lasting permission is rejected, and invalid_grant asks to connect again", async () => {
  const client = { id: "id", secret: "secret" };
  const grant = { code: "c", verifier: "v", redirectUri: "http://127.0.0.1:1/" };
  const answer =
    (body: object, status = 200) =>
    async () =>
      Response.json(body, { status });
  const exchange = (fetch: () => Promise<Response>) =>
    exchangeCode(fetch, "youtube", client, grant, clock.now());
  await expect(exchange(answer({ access_token: "a", expires_in: 3600 }))).rejects.toThrow(
    /lasting permission/,
  );
  const tokens = await exchange(answer({ access_token: "a", refresh_token: "r", expires_in: 3600 }));
  expect(tokens).toEqual({
    ...{ access: "a", refresh: "r", accessExpiresAt: at(60).toISOString(), refreshExpiresAt: null },
  });
  const revoked = renew(answer({ error: "invalid_grant" }, 400), "youtube", client, "r", clock.now());
  await expect(revoked).rejects.toMatchObject({ kind: "auth" });
});

test.each([
  `Bearer ${DECOY}`,
  `{"access_token":"${DECOY}","x":1}`,
  `refresh_token=${DECOY}&a=1`,
  `client_secret: ${DECOY}`,
  `https://graph.instagram.com/me?x=${DECOY}`,
  `https://upload.example/s?upload_id=${DECOY}`,
])("no text leaves with a credential: %s", (text) => {
  expect(redact(text)).not.toContain(DECOY);
});
