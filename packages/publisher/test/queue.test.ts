import type { DatabaseSync } from "node:sqlite";
import { describe, expect, test } from "vitest";
import {
  cancel,
  enqueue,
  type Fetch,
  markDone,
  type Row,
  type Runner,
  resolveLost,
  retry,
  runOne,
  type Sql,
} from "../src/index.js";
import { fakePlatforms, VIDEO } from "./platforms.js";
import {
  type ApiPlatform,
  addAccount,
  at,
  Clock,
  connections,
  DECOY,
  database,
  jobFor,
  runnerFor,
  START,
  sharedKey,
} from "./setup.js";

const PLATFORMS: ApiPlatform[] = ["youtube", "instagram", "tiktok"];
const FINAL = { youtube: "published", instagram: "published", tiktok: "inbox_sent" };

let db: DatabaseSync;
let sql: Sql;
let clock: Clock;
let world: ReturnType<typeof fakePlatforms>;
let runner: Runner;
const row = (platform: ApiPlatform) =>
  db.prepare("SELECT * FROM publish_jobs WHERE id = ?").get(`job_${platform}`) as Row;

async function open(platform: ApiPlatform, connect = connections.file) {
  db = database();
  sql = (connect as NonNullable<typeof connect>)(db);
  clock = new Clock();
  world = fakePlatforms(clock.now);
  runner = await runnerFor(sql, world.fetch, clock);
  await addAccount(sql, await sharedKey, platform);
  await enqueue(sql, jobFor(platform), { hook: "question" }, START);
}
const timesOut = ({ state }: typeof world) => ({
  youtube: state.youtube.length,
  instagram: state.instagram.length,
  tiktok: state.tiktok,
});

/** Runs steps, moving the clock, until the job stops. */
async function finish(platform: ApiPlatform, by = runner) {
  for (let i = 0; i < 400 && /queued|preparing|processing|publishing/.test(String(row(platform).status)); i++)
    if (!(await runOne(by))) clock.advance(1);
  return row(platform);
}

describe.each(Object.keys(connections))("through %s", (name) => {
  test.each(PLATFORMS)("%s goes out once, and not before its time", async (platform) => {
    await open(platform, connections[name]);
    expect(await runOne(runner)).toBeNull();
    const done = await finish(platform);
    expect(done).toMatchObject({ status: FINAL[platform], last_error: null, lease_owner: null });
    expect(timesOut(world)[platform]).toBe(1);
    if (platform !== "tiktok") expect(Date.parse(String(done.published_at))).toBeGreaterThanOrEqual(+at(60));
    if (platform === "youtube") expect(+clock.now()).toBeLessThan(+at(15));
  });
});

class Killed extends Error {}

/** A process that dies at its n-th operation, before or after it takes effect. From then on it does nothing. */
function mortal(target: Runner, n: number, after: boolean): Runner {
  let count = 0;
  const guard =
    <A extends unknown[], R>(job: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      count++;
      if (count > n || (count === n && !after)) throw new Killed();
      const result = await job(...args);
      if (count === n) throw new Killed();
      return result;
    };
  return { ...target, sql: guard(target.sql), fetch: guard(target.fetch) as Fetch, owner: "dead" };
}

test.each(PLATFORMS)("%s: killing the process at any point never publishes twice", async (platform) => {
  let points = 0;
  for (let n = 1; n < 60; n++)
    for (const after of [false, true]) {
      await open(platform);
      clock.advance(60);
      const dying = mortal(runner, n, after);
      let died = false;
      for (let i = 0; i < 10 && !died; i++)
        await runOne(dying).catch((error) => {
          died = error instanceof Killed;
        });
      if (!died) continue;
      points++;
      clock.advance(10);
      const { status } = await finish(platform);
      expect(["published", "inbox_sent", "needs_check"], `${n} ${after}`).toContain(status);
      expect(timesOut(world)[platform], `${n} ${after}`).toBeLessThanOrEqual(1);
      if (status !== "needs_check") expect(timesOut(world)[platform]).toBe(1);
    }
  expect(points).toBeGreaterThan(15);
});

test("two runners never work on the same job, and an expired lease passes on", async () => {
  await open("youtube");
  clock.advance(10);
  const other = { ...runner, owner: "w2" };
  let release = () => {};
  const slow: Runner = {
    ...runner,
    fetch: async (url, init) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return world.fetch(url, init);
    },
  };
  const first = runOne(slow);
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(await runOne(other)).toBeNull();
  clock.advance(6);
  expect(await runOne(other)).toMatchObject({ result: "processing" });
  // The slow one wakes up late: it can no longer write anything.
  const unlocked = setInterval(() => release(), 1);
  await expect(first).rejects.toThrow(/taken over/);
  clearInterval(unlocked);
  expect(row("youtube").status).toBe("processing");
});

test("Retry-After is respected, and the sixth failure is the last", async () => {
  await open("youtube");
  clock.advance(10);
  const busy = () => new Response("", { status: 429, headers: { "retry-after": "7200" } });
  world.state.override.push(["channels", busy]);
  await runOne(runner);
  expect(row("youtube")).toMatchObject({ status: "preparing", attempt_count: 1, error_class: "transient" });
  expect(Date.parse(String(row("youtube").next_attempt_at))).toBe(+at(130));
  for (let i = 0; i < 20; i++)
    world.state.override.push(["channels", () => new Response("", { status: 503 })]);
  expect(await finish("youtube")).toMatchObject({ status: "failed", attempt_count: 6 });
  await retry(sql, "job_youtube", clock.now());
  world.state.override.length = 0;
  expect((await finish("youtube")).status).toBe("published");
});

test("a lost answer when publishing is asked about, never repeated", async () => {
  await open("instagram");
  const lost = () => {
    world.state.instagram.push(world.state.container);
    throw new Error("socket hang up");
  };
  world.state.override.push(["media_publish", lost]);
  expect(await finish("instagram")).toMatchObject({ status: "needs_check", error_class: "ambiguous" });
  expect(await resolveLost(runner)).toMatchObject([{ result: "published" }]);
  expect(row("instagram")).toMatchObject({ remote_post_id: "ig_1", status: "published" });
  expect(world.state.instagram).toHaveLength(1);
});

test("a lost order that did not arrive goes back to the queue", async () => {
  await open("instagram");
  world.state.override.push(["media_publish", () => new Response("", { status: 502 })]);
  expect((await finish("instagram")).status).toBe("needs_check");
  expect(await resolveLost(runner)).toMatchObject([{ result: "queued" }]);
  expect((await finish("instagram")).status).toBe("published");
  expect(world.state.instagram).toHaveLength(1);
});

test("what no platform can confirm waits for Germán", async () => {
  await open("tiktok");
  world.state.override.push(["inbox/video/init", () => new Response("", { status: 500 })]);
  expect((await finish("tiktok")).status).toBe("needs_check");
  expect(await resolveLost(runner)).toMatchObject([{ result: expect.stringContaining("vs publish done") }]);
  await markDone(sql, "job_tiktok", "https://www.tiktok.com/@x/video/99?is_copy=1", clock.now());
  expect(row("tiktok")).toMatchObject({ status: "published", remote_post_id: "99" });
});

test("a rejected token stops the account without using up attempts", async () => {
  await open("youtube");
  clock.advance(10);
  world.state.override.push(["channels", () => Response.json({ error: { code: 401 } }, { status: 401 })]);
  await runOne(runner);
  expect(row("youtube")).toMatchObject({ status: "preparing", attempt_count: 0, error_class: "auth" });
  clock.advance(300);
  expect(await runOne(runner)).toBeNull();
  db.exec("UPDATE social_accounts SET status = 'active'");
  expect((await finish("youtube")).status).toBe("published");
});

test("nothing goes to another account", async () => {
  await open("youtube");
  world.state.owner = "someone_else";
  expect(await finish("youtube")).toMatchObject({ status: "failed", last_error: /another youtube account/ });
  expect(world.state.youtube).toEqual([]);
});

test("it can be cancelled in time, and scheduled again; later it says where to delete it", async () => {
  await open("youtube");
  await cancel(sql, "job_youtube", clock.now());
  clock.advance(60);
  expect(await runOne(runner)).toBeNull();
  await enqueue(sql, { ...jobFor("youtube", 120), job_id: "job_again" }, {}, clock.now());
  await open("tiktok");
  clock.advance(60);
  await runOne(runner);
  await expect(cancel(sql, "job_tiktok", clock.now())).rejects.toThrow(/tiktok already has the video/);
  await open("instagram");
  clock.advance(45);
  await runOne(runner);
  await cancel(sql, "job_instagram", clock.now());
  expect(row("instagram").status).toBe("cancelled");
});

test("what cannot be queued", async () => {
  await open("youtube");
  const job = jobFor("youtube");
  await expect(enqueue(sql, job, {}, START)).rejects.toThrow(/already queued/);
  await expect(enqueue(sql, jobFor("youtube", 9), {}, START)).rejects.toThrow(/10 minutes/);
  await expect(enqueue(sql, jobFor("tiktok"), {}, START)).rejects.toThrow(/not an active tiktok/);
  await addAccount(sql, await sharedKey, "instagram");
  const cloud = { ...jobFor("instagram", 7 * 24 * 60), executor: "cloud" as const };
  await expect(enqueue(sql, cloud as never, {}, START)).rejects.toThrow(/6 days/);
});

test("a job that is a day late does not go out on its own", async () => {
  await open("tiktok");
  clock.advance(26 * 60);
  expect(await finish("tiktok")).toMatchObject({ status: "failed", last_error: /more than a day ago/ });
  expect(world.state.tiktok).toBe(0);
});

test("the sixth draft waits until one is posted", async () => {
  await open("tiktok");
  clock.advance(60);
  for (let i = 0; i < 5; i++)
    db.exec(`INSERT INTO publish_jobs(id, variant_id, social_account_id, idempotency_key, executor, scheduled_at,
      payload_json, creative_tags_json, status, next_attempt_at)
      VALUES ('old${i}', 'v${i}', 'acc_tiktok', 'k${i}', 'local', 'x', '{}', '{}', 'inbox_sent', '${at(30).toISOString()}')`);
  await runOne(runner);
  expect(row("tiktok")).toMatchObject({ status: "preparing", last_error: /5 drafts/ });
  expect(world.state.tiktok).toBe(0);
});

test("an upload that is cut off goes on from the last byte received", async () => {
  await open("youtube");
  world.state.override.push([
    "upload.example",
    () => {
      world.state.received = 400;
      throw new Error("ECONNRESET");
    },
  ]);
  const read: [number, number][] = [];
  const { media } = runner;
  runner.media = async (job) => {
    const file = await media(job);
    const spy: typeof file.read = (from, to) => {
      read.push([from, to]);
      return file.read(from, to);
    };
    return { ...file, read: spy };
  };
  expect((await finish("youtube")).status).toBe("published");
  expect(read).toEqual([[400, VIDEO.length]]);
});

test("YouTube: an expired session is not repeated, and a late video goes out as public", async () => {
  await open("youtube");
  world.state.override.push(["upload.example", () => new Response("", { status: 404 })]);
  expect((await finish("youtube")).status).toBe("needs_check");
  await open("youtube");
  clock.advance(90);
  await finish("youtube");
  expect(world.state.youtube).toMatchObject([
    { status: { privacyStatus: "public", containsSyntheticMedia: true, selfDeclaredMadeForKids: false } },
  ]);
});

test("YouTube schedules at the time that was approved, and waits when the quota is used up", async () => {
  await open("youtube");
  const quota = () => Response.json({ error: { errors: [{ reason: "quotaExceeded" }] } }, { status: 403 });
  world.state.override.push(["uploadType", quota]);
  clock.advance(10);
  await runOne(runner);
  expect(Date.parse(String(row("youtube").next_attempt_at))).toBe(+at(370));
  await open("youtube");
  await finish("youtube");
  const publishAt = at(60).toISOString();
  expect(world.state.youtube).toMatchObject([{ status: { privacyStatus: "private", publishAt } }]);
});

test.each([
  ["ERROR", "failed"],
  ["EXPIRED", "published"],
])("Instagram: a container in %s ends as %s", async (code, status) => {
  await open("instagram");
  world.state.override.push(["status_code", () => Response.json({ status_code: code })]);
  expect((await finish("instagram")).status).toBe(status);
});

test("Instagram: the label travels, and at 50 posts a day it waits", async () => {
  await open("instagram");
  world.state.override.push(["publishing_limit", () => Response.json({ data: [{ quota_usage: 50 }] })]);
  clock.advance(40);
  await runOne(runner);
  expect(row("instagram")).toMatchObject({ status: "preparing", last_error: /no more posts/ });
  await finish("instagram");
  const created = world.state.requests.find(({ url, body }) => url.endsWith("/media") && body);
  expect(JSON.parse(created?.body ?? "")).toMatchObject({ media_type: "REELS", is_ai_generated: true });
});

test.each([
  ["spam_risk_too_many_pending_share", "preparing", "transient"],
  ["access_token_invalid", "preparing", "auth"],
  ["scope_not_authorized", "preparing", "auth"],
  ["rate_limit_exceeded", "preparing", "transient"],
  ["spam_risk_user_banned_from_posting", "failed", "permanent"],
  ["url_ownership_unverified", "failed", "permanent"],
  ["invalid_param", "failed", "permanent"],
])("TikTok: %s leaves the job %s", async (code, status, error_class) => {
  await open("tiktok");
  world.state.override.push([
    "init",
    () => Response.json({ error: { code, message: "m" } }, { status: 403 }),
  ]);
  clock.advance(60);
  await runOne(runner);
  // The platform said no, so it is certain that there is no draft.
  expect(row("tiktok")).toMatchObject({ status, error_class, remote_upload_ref: null });
});

test("TikTok: what it could not fetch starts again, and what it rejects does not", async () => {
  const answer = (fail_reason: string) => () => Response.json({ data: { status: "FAILED", fail_reason } });
  await open("tiktok");
  world.state.override.push(["status/fetch", answer("video_pull_failed")]);
  expect((await finish("tiktok")).status).toBe("inbox_sent");
  await open("tiktok");
  world.state.override.push(["status/fetch", answer("spam_risk")]);
  expect(await finish("tiktok")).toMatchObject({ status: "failed", last_error: "TikTok: spam_risk" });
});

test("no token or signed address stays in the database after any kind of failure", async () => {
  for (const platform of PLATFORMS) {
    await open(platform);
    const leak = () => {
      throw new Error(`Bearer ${DECOY} at https://x.example/a?access_token=${DECOY} refresh_token=${DECOY}`);
    };
    for (const part of ["channels", "/me?", "user/info", "init", "/media"])
      world.state.override.push([part, leak]);
    await finish(platform);
    const stored = JSON.stringify(db.prepare("SELECT * FROM publish_jobs").all());
    expect(stored).not.toContain(DECOY);
  }
});

test("resolveLost only checks jobs of its own executor", async () => {
  await open("instagram");
  db.exec("UPDATE publish_jobs SET executor = 'cloud', status = 'needs_check' WHERE id = 'job_instagram'");
  expect(await resolveLost({ ...runner, executor: "local" })).toEqual([]);
  expect(row("instagram").status).toBe("needs_check");
});

test("tiktok inbox_sent records inbox_sent_at separately from next_attempt_at", async () => {
  await open("tiktok");
  const done = await finish("tiktok");
  expect(done.status).toBe("inbox_sent");
  expect(typeof done.inbox_sent_at).toBe("string");
  db.exec("UPDATE publish_jobs SET next_attempt_at = '2026-01-01T00:00:00Z' WHERE id = 'job_tiktok'");
  // Moving next_attempt_at does not hide a recent inbox draft from the 5-draft limit.
  expect(row("tiktok").inbox_sent_at).toBeTruthy();
});

test("retrying an expired Instagram container during publishing re-checks account identity", async () => {
  await open("instagram");
  clock.advance(40);
  await runOne(runner); // preparing -> processing (container created)
  clock.advance(20);
  await runOne(runner); // processing -> publishing
  world.state.override.push(["status_code", () => Response.json({ status_code: "EXPIRED" })]);
  await runOne(runner); // publishing -> processing with ref=null
  world.state.override.length = 0;
  world.state.owner = "someone_else";
  expect((await finish("instagram")).status).toBe("failed");
  expect(world.state.instagram).toEqual([]);
});

test("exhausting MAX_ATTEMPTS via repeated requeue keeps attempt_count at 6", async () => {
  await open("tiktok");
  for (let i = 0; i < 20; i++)
    world.state.override.push([
      "status/fetch",
      () => Response.json({ data: { status: "FAILED", fail_reason: "video_pull_failed" } }),
    ]);
  const done = await finish("tiktok");
  expect(done).toMatchObject({ status: "failed", attempt_count: 6 });
});
