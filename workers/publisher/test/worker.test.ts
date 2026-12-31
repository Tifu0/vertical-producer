import type { DatabaseSync } from "node:sqlite";
import { newKey } from "@vs/publisher";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { D1, Sql } from "../../../packages/publisher/src/index.js";
import {
  addAccount,
  connections,
  database,
  jobFor,
  sharedKey,
} from "../../../packages/publisher/test/setup.js";
import worker, { staleMedia } from "../src/index.js";
import type { Bucket } from "../src/media.js";

const KEY = `m/${"a".repeat(32)}.mp4`;
const SITE = "https://vertical.example.workers.dev";
const VIDEO = "0123456789";

let db: DatabaseSync;
let sql: Sql;
const deleted: string[] = [];
beforeEach(() => {
  db = database();
  sql = connections.binding?.(db) as Sql;
  deleted.length = 0;
});
afterEach(() => {
  db.close();
  vi.restoreAllMocks();
});

const bucket: Bucket = {
  head: async (key) => (key === KEY ? { size: VIDEO.length, httpEtag: '"e"' } : null),
  get: async (_key, { range }) => ({
    body: new Response(VIDEO.slice(range.offset, range.offset + range.length)).body as ReadableStream<
      Uint8Array<ArrayBuffer>
    >,
  }),
  delete: async (keys) => void deleted.push(...keys),
};
const DB: D1 = {
  prepare: (text) => ({
    bind: (...values) => ({ all: async () => ({ results: db.prepare(text).all(...values) as never }) }),
  }),
};
const env = () => ({ DB, MEDIA: bucket, TOKEN_KEY: newKey(), PUBLIC_URL: SITE });
const get = (path: string, init: RequestInit = {}, extra = {}) =>
  worker.fetch(new Request(SITE + path, init), { ...env(), ...extra });

test("a video is served whole, in parts and without a body", async () => {
  const whole = await get(`/${KEY}`);
  expect([whole.status, await whole.text()]).toEqual([200, VIDEO]);
  expect(whole.headers.get("x-robots-tag")).toBe("noindex");
  const parts = [
    ["bytes=2-4", 206, "bytes 2-4/10", "234"],
    ["bytes=7-", 206, "bytes 7-9/10", "789"],
    ["bytes=-2", 206, "bytes 8-9/10", "89"],
    ["bytes=5-999", 206, "bytes 5-9/10", "56789"],
    ["bytes=10-", 416, "bytes */10", ""],
    ["bytes=0-1,4-5", 200, null, VIDEO],
  ] as const;
  for (const [range, status, content, text] of parts) {
    const response = await get(`/${KEY}`, { headers: { range } });
    expect([response.status, response.headers.get("content-range"), await response.text()], range).toEqual([
      ...[status, content, text],
    ]);
  }
  const head = await get(`/${KEY}`, { method: "HEAD" });
  expect([head.headers.get("content-length"), await head.text()]).toEqual(["10", ""]);
});

test("nothing else can be read, and the pages that the platforms ask for exist", async () => {
  for (const path of ["/m/", `/m/${"b".repeat(32)}.mp4`, "/m/../secret", "/other"])
    expect((await get(path)).status, path).toBe(404);
  expect((await get("/", { method: "POST" })).status).toBe(405);
  for (const path of ["/", "/privacy", "/terms"]) expect((await get(path)).status).toBe(200);
  expect((await get("/m/tiktokabc.txt")).status).toBe(404);
  const code = await get("/m/tiktokabc.txt", {}, { TIKTOK_SITE_CODE: "abc" });
  expect(await code.text()).toBe("tiktok-developers-site-verification=abc");
});

async function job(id: string, status: string, published: string | null) {
  const payload = {
    ...jobFor("instagram"),
    job_id: `job_${id}`,
    executor: "cloud",
    r2_key: `m/${id.padEnd(32, "0")}.mp4`,
  };
  await sql(
    `INSERT INTO publish_jobs(id, variant_id, social_account_id, idempotency_key, executor, scheduled_at, payload_json,
       creative_tags_json, status, next_attempt_at, published_at, created_at)
     VALUES (:id, 'v', 'acc_instagram', :id, 'cloud', :at, :payload, '{}', :status, :at, :published, :at)`,
    { id, at: "2026-12-29T10:00:00Z", payload: JSON.stringify(payload), status, published },
  );
}

test("each minute one step is taken, and an error does not stop the cron", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  await worker.scheduled({ cron: "* * * * *" }, env());
  expect(log).not.toHaveBeenCalled();
  await addAccount(sql, await sharedKey, "instagram");
  await job("aaaa", "queued", null);
  // Sealed with another key: the step fails, and it is written down.
  await worker.scheduled({ cron: "* * * * *" }, env());
  expect(log).toHaveBeenCalledTimes(1);
  await worker.scheduled({ cron: "* * * * *" }, { ...env(), TOKEN_KEY: "bad" });
  expect(error).toHaveBeenCalledTimes(1);
});

test("the videos that nobody needs any more are deleted once a day", async () => {
  await addAccount(sql, await sharedKey, "instagram");
  await job("aaaa", "published", "2026-12-29T12:00:00Z");
  await job("bbbb", "published", "2026-12-31T09:00:00Z");
  await job("cccc", "cancelled", null);
  await job("dddd", "queued", null);
  await job("eeee", "failed", null);
  const keys = await staleMedia(sql, new Date("2026-12-31T10:00:00Z"));
  expect(keys.map((key) => key.slice(2, 6)).sort()).toEqual(["aaaa", "cccc"]);
});

test("staleMedia deletes taken-over local jobs, honors inbox_sent_at, and preserves shared keys", async () => {
  await addAccount(sql, await sharedKey, "instagram");
  await addAccount(sql, await sharedKey, "tiktok");
  await job("ffff", "published", "2026-12-29T12:00:00Z");
  await sql("UPDATE publish_jobs SET executor = 'local' WHERE id = 'ffff'");

  const shared = `m/${"d".repeat(32)}.mp4`;
  const payload = (platform: "instagram" | "tiktok") =>
    JSON.stringify({ ...jobFor(platform), job_id: `job_${platform}`, executor: "cloud", r2_key: shared });
  await sql(
    `INSERT INTO publish_jobs(id, variant_id, social_account_id, idempotency_key, executor, scheduled_at, payload_json,
       creative_tags_json, status, next_attempt_at, published_at, created_at)
     VALUES ('sh_ig', 'v_s', 'acc_instagram', 'sh_ig', 'cloud', :at, :payload, '{}', 'published', :at, :at, :at)`,
    { at: "2026-12-29T10:00:00Z", payload: payload("instagram") },
  );
  await sql(
    `INSERT INTO publish_jobs(id, variant_id, social_account_id, idempotency_key, executor, scheduled_at, payload_json,
       creative_tags_json, status, next_attempt_at, created_at)
     VALUES ('sh_tt', 'v_s', 'acc_tiktok', 'sh_tt', 'cloud', :at, :payload, '{}', 'queued', :at, :at)`,
    { at: "2026-12-29T10:00:00Z", payload: payload("tiktok") },
  );

  const inboxKey = `m/${"e".repeat(32)}.mp4`;
  const inboxPayload = JSON.stringify({
    ...jobFor("tiktok"),
    job_id: "job_tt_old",
    executor: "cloud",
    r2_key: inboxKey,
  });
  await sql(
    `INSERT INTO publish_jobs(id, variant_id, social_account_id, idempotency_key, executor, scheduled_at, payload_json,
       creative_tags_json, status, next_attempt_at, inbox_sent_at, created_at)
     VALUES ('tt_old', 'v_i', 'acc_tiktok', 'tt_old', 'cloud', :at, :payload, '{}', 'inbox_sent', :recent, :old, :at)`,
    {
      at: "2026-12-29T10:00:00Z",
      recent: "2026-12-31T09:30:00Z",
      old: "2026-12-29T10:00:00Z",
      payload: inboxPayload,
    },
  );

  const keys = await staleMedia(sql, new Date("2026-12-31T10:00:00Z"));
  expect(keys).toContain(`m/${"ffff".padEnd(32, "0")}.mp4`);
  expect(keys).toContain(inboxKey);
  expect(keys).not.toContain(shared);
});
