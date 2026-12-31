import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { decrypt, type Fetch, fileSql, importKey, placeOf } from "@vs/publisher";
import { afterEach, beforeEach, expect, test } from "vitest";
import { addAccount, DECOY, database } from "../../../publisher/test/setup.js";
import { cloud, parseCloud, rotateKey, workerSecrets } from "../../src/commands/cloud.js";
import { bucketSize, uploadVideo } from "../../src/publishing/bucket.js";
import { openStore, tokenKey } from "../../src/publishing/store.js";
import { serveVideos } from "../../src/publishing/tunnel.js";
import { CLOUD, fakePc, type Pc, writeCloud } from "./fixture.js";

let root: string;
let pc: Pc;
let d1: DatabaseSync;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "vs-cloud-"));
  pc = fakePc(root);
  d1 = database();
});
afterEach(() => {
  d1.close();
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

/** Cloudflare: D1 over a real SQLite, a bucket in pages of one object, and the Worker. */
function cloudflare(sizes: number[] = [1]) {
  const uploads: string[] = [];
  const fetch: Fetch = async (url, init = {}) => {
    if (url.startsWith(CLOUD.worker_url)) return new Response("home");
    expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${DECOY}`);
    if (url.includes("/d1/")) {
      const { sql, params } = JSON.parse(String(init.body));
      return Response.json({ success: true, result: [{ results: d1.prepare(sql).all(...params) }] });
    }
    if (init.method === "PUT") {
      uploads.push(url);
      return Response.json({ success: true });
    }
    const page = Number(new URL(url).searchParams.get("cursor") ?? 0);
    const result_info = { cursor: String(page + 1), is_truncated: page + 1 < sizes.length };
    return Response.json({ success: true, result: [{ size: sizes[page] }], result_info });
  };
  return { fetch, uploads };
}
const connectCloud = (fetch: Fetch) =>
  cloud({ action: "connect", config: CLOUD }, root, pc.print, { ...pc.tools, fetch });

test("connecting Cloudflare moves the accounts, and the PC stops using its own queue", async () => {
  const local = await openStore(root, pc.secrets, pc.tools.fetch);
  await addAccount(local.sql, await tokenKey(pc.secrets), "youtube");
  local.close();
  const { fetch } = cloudflare();
  expect(await connectCloud(fetch)).toBe(0);
  expect(d1.prepare("SELECT id, handle FROM social_accounts").all()).toEqual([
    { id: "acc_youtube", handle: "@x" },
  ]);
  expect(existsSync(join(root, "workspace/publish.db"))).toBe(false);
  const store = await openStore(root, pc.secrets, fetch);
  expect(store.cloud).toEqual(CLOUD);
  expect(await store.sql("SELECT id FROM social_accounts")).toHaveLength(1);
  expect(pc.lines.join()).not.toContain(DECOY);
});

test("if something does not answer, everything stays on the PC", async () => {
  const { fetch } = cloudflare();
  const down: Fetch = async (url, init) =>
    url.startsWith(CLOUD.worker_url) ? new Response("", { status: 404 }) : fetch(url, init);
  await expect(connectCloud(down)).rejects.toThrow(/the Worker answers 404/);
  expect(existsSync(join(root, "workspace/cloud.json"))).toBe(false);
  expect(pc.kept.size).toBe(0);
});

test("the bucket never goes over what is free", async () => {
  const GB = 1024 ** 3;
  const full = cloudflare([3 * GB, 2 * GB]);
  expect(await bucketSize(full.fetch, CLOUD, DECOY)).toBe(5 * GB);
  const data = new Uint8Array(10);
  await expect(uploadVideo(full.fetch, CLOUD, DECOY, "m/a.mp4", data)).rejects.toThrow(/5 GB/);
  expect(full.uploads).toHaveLength(0);
  const free = cloudflare();
  await uploadVideo(free.fetch, CLOUD, DECOY, "m/a.mp4", data);
  expect(free.uploads).toEqual([
    expect.stringMatching(/r2\/buckets\/vertical-publisher\/objects\/m\/a\.mp4$/),
  ]);
});

test("a rotated key opens every token, and the old one opens none", async () => {
  const store = await openStore(root, pc.secrets, pc.tools.fetch);
  const old = await tokenKey(pc.secrets);
  await addAccount(store.sql, old, "youtube");
  expect(await rotateKey(root, pc.print, pc.tools)).toBe(0);
  const [row] = await store.sql("SELECT access_token_enc, token_version FROM social_accounts");
  store.close();
  const sealed = String(row?.access_token_enc);
  const place = placeOf("acc_youtube", "access_token_enc");
  expect(await decrypt(await importKey(String(pc.kept.get("token-key"))), sealed, place)).toBe(DECOY);
  await expect(decrypt(old, sealed, place)).rejects.toThrow();
  expect(row?.token_version).toBe(2);
});

test("rotateKey rolls back updated accounts and restores the old key if a later update fails", async () => {
  writeCloud(root);
  await pc.secrets.set("cloudflare-token", DECOY);
  const oldKey = await tokenKey(pc.secrets);
  const oldRaw = pc.kept.get("token-key");
  await addAccount(fileSql(d1), oldKey, "youtube");
  await addAccount(fileSql(d1), oldKey, "instagram");
  let updates = 0;
  const flaky: Fetch = async (url, init = {}) => {
    if (url.includes("/d1/")) {
      const { sql, params } = JSON.parse(String(init.body));
      if (sql.startsWith("UPDATE social_accounts")) {
        updates++;
        if (updates === 2) return Response.json({ success: false, errors: [{ message: "network drop" }] });
      }
      return Response.json({ success: true, result: [{ results: d1.prepare(sql).all(...params) }] });
    }
    return Response.json({ success: true });
  };
  await expect(rotateKey(root, pc.print, { ...pc.tools, fetch: flaky })).rejects.toThrow(/network drop/);
  expect(pc.kept.get("token-key")).toBe(oldRaw);
  const rows = d1.prepare("SELECT id, access_token_enc FROM social_accounts ORDER BY id").all();
  for (const row of rows)
    expect(
      await decrypt(oldKey, String(row.access_token_enc), placeOf(String(row.id), "access_token_enc")),
    ).toBe(DECOY);
});

test("the Worker only receives what it needs", async () => {
  await expect(workerSecrets(root, pc.secrets)).rejects.toThrow(/connect Cloudflare first/);
  writeCloud(root);
  await pc.secrets.set("cloudflare-token", DECOY);
  await pc.secrets.set("youtube-client-secret", DECOY);
  await pc.secrets.set("tiktok-client-id", "tt");
  const values = await workerSecrets(root, pc.secrets);
  expect(Object.keys(values).sort()).toEqual(["PUBLIC_URL", "TIKTOK_CLIENT_ID", "TOKEN_KEY"]);
  expect(Object.values(values)).not.toContain(DECOY);
});

test("the arguments of the cloud are checked", () => {
  const base = `connect --account ${CLOUD.account_id} --database ${CLOUD.database_id}`;
  expect(parseCloud(`${base} --worker ${CLOUD.worker_url}`.split(" "))).toMatchObject({
    config: { bucket: null },
  });
  expect(parseCloud(`${base} --worker http://x.dev`.split(" "))).toBeNull();
  expect(parseCloud(["secrets"])).toEqual({ action: "secrets" });
});

test("through the tunnel only the video that was added can be seen, also in parts", async () => {
  const file = join(root, "a.mp4");
  writeFileSync(file, "0123456789");
  const { port, add, close } = await serveVideos();
  try {
    add("m/abc.mp4", file);
    const get = (path: string, range?: string) =>
      fetch(`http://127.0.0.1:${port}/${path}`, range ? { headers: { range } } : {});
    expect(await (await get("m/abc.mp4")).text()).toBe("0123456789");
    const part = await get("m/abc.mp4", "bytes=2-4");
    expect([part.status, part.headers.get("content-range"), await part.text()]).toEqual([
      206,
      "bytes 2-4/10",
      "234",
    ]);
    const suffix = await get("m/abc.mp4?v=1", "bytes=-2");
    expect([suffix.status, suffix.headers.get("content-range"), await suffix.text()]).toEqual([
      206,
      "bytes 8-9/10",
      "89",
    ]);
    expect(suffix.headers.get("x-robots-tag")).toBe("noindex");
    expect(suffix.headers.get("cache-control")).toBe("private, max-age=3600");
    expect((await get("m/abc.mp4", "bytes=10-")).status).toBe(416);
    expect((await get("a.mp4")).status).toBe(404);
    expect((await get("../a.mp4")).status).toBe(404);
  } finally {
    close();
  }
});
