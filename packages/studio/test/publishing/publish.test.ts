import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { addAccount, DECOY } from "../../../publisher/test/setup.js";
import { approve } from "../../src/commands/approve.js";
import { parsePublish, publish } from "../../src/commands/publish.js";
import { connectManual } from "../../src/publishing/accounts.js";
import { openStore, tokenKey } from "../../src/publishing/store.js";
import { newRoot, reviewBatch } from "../review/fixture.js";
import { fakePc, type Pc, writeCloud } from "./fixture.js";

let root: string;
let ids: string[];
let pc: Pc;
const PLATFORMS = ["youtube", "instagram", "tiktok", "x"];
beforeEach(async () => {
  root = newRoot();
  pc = fakePc(root);
  let batch = "";
  ({ ids, batch } = await reviewBatch(root));
  const file = join(root, `workspace/batches/${batch}/brief.json`);
  const brief = { ...JSON.parse(readFileSync(file, "utf8")), target_platforms: PLATFORMS };
  writeFileSync(file, JSON.stringify(brief));
  await approve(
    String(ids[0]),
    root,
    () => {},
    async () => {},
  );
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

const run = async (command: string) => {
  const options = parsePublish(command.split(" "));
  if (!options) throw new Error(`invalid: ${command}`);
  pc.lines.length = 0;
  const code = await publish(options, root, pc.print, pc.tools);
  return { code, text: pc.lines.join("\n") };
};
const withStore = async <T>(use: (store: Awaited<ReturnType<typeof openStore>>) => Promise<T>) => {
  const store = await openStore(root, pc.secrets, pc.tools.fetch);
  try {
    return await use(store);
  } finally {
    store.close();
  }
};
const connect = (...platforms: string[]) =>
  withStore(async ({ sql }) => {
    const key = await tokenKey(pc.secrets);
    for (const platform of platforms)
      if (platform === "x" || platform === "instagram")
        await connectManual(
          { ...pc.tools, sql, key: async () => key },
          platform,
          { profile: "prof_a11", locale: "es" },
          "@clips",
        );
      else await addAccount(sql, key, platform as "youtube");
  });
const jobOf = (text: string, platform: string) =>
  text.match(new RegExp(`(job_\\w+) .*${platform}`))?.[1] ?? "";

test("an approved variant goes out on every account, once", async () => {
  await connect(...PLATFORMS);
  const queued = await run(`queue ${ids[0]} --at 2026-12-31T14:00:00Z`);
  expect(queued.code).toBe(0);
  const again = await run(`queue ${ids[0]} --at 2026-12-31T15:00:00Z`);
  expect(again).toMatchObject({ code: 1, text: expect.stringMatching(/youtube: it was already queued/) });

  // Nothing leaves during the ten minutes to call it off.
  expect((await run("run --dry-run")).text).toMatch(/^0 jobs/);
  expect(pc.state.requests).toHaveLength(0);
  expect((await run("run --wait")).code).toBe(0);
  expect(pc.state.youtube).toHaveLength(1);
  expect(pc.state.tiktok).toBe(1);
  expect(pc.state.youtube[0]).toMatchObject({
    status: { publishAt: expect.stringContaining("2026-12-31T14:00") },
  });
  const { text } = await run("list");
  expect(text).toMatch(/published {2}youtube/);
  expect(text).toMatch(/inbox_sent {2}tiktok/);
  expect(text.match(/manual_pending/g)).toHaveLength(2);
  expect(text).not.toContain(DECOY);

  const kit = await run(`kit ${jobOf(text, "manual_pending  x")}`);
  expect(kit.text).toMatch(/Vídeo: .*master\.mp4/);
  expect(kit.text).toMatch(/Etiqueta de IA/);
  expect(pc.opened).toEqual([expect.stringMatching(/^https:\/\/x\.com\/intent\/post\?text=/)]);
  await run(`done ${jobOf(text, "manual_pending  x")} --url https://x.com/clips/status/123?s=20`);
  expect((await run("list")).text).toMatch(/published {2}x .*status\/123/);
});

test("the dry run shows the jobs without tokens, and neither writes nor connects", async () => {
  await connect("youtube", "tiktok");
  const { code, text } = await run(`queue ${ids[0]} --at 2026-12-31T14:00:00Z --dry-run`);
  expect(code).toBe(0);
  expect(text).toMatch(/"platform": "youtube"/);
  expect(text).toMatch(/instagram: there is no active es account/);
  expect(text).not.toContain(DECOY);
  expect(pc.state.requests).toHaveLength(0);
  expect((await run("list")).text).toMatch(/nothing in the queue/);
});

test("without approval, with another video or at a bad time, nothing is queued", async () => {
  await connect("youtube");
  const time = "--at 2026-12-31T14:00:00Z";
  await expect(run(`queue ${ids[1]} ${time}`)).rejects.toThrow(/only an approved variant/);
  await expect(run(`queue ${ids[0]} --at 2026-12-31T10:05:00Z`)).rejects.toThrow(/10 minutes/);
  await expect(run(`queue ${ids[0]} --at tomorrow`)).rejects.toThrow(/not a date/);
  writeFileSync(join(root, `workspace/renders/${ids[0]}/v1/master.mp4`), "another");
  await expect(run(`queue ${ids[0]} ${time}`)).rejects.toThrow(/not the video that passed QA/);
  expect((await run("list")).text).toMatch(/nothing in the queue/);
});

test("a cancelled job does not go out, and the pause stops the rest", async () => {
  await connect("youtube", "tiktok");
  const { text } = await run(`queue ${ids[0]} --at 2026-12-31T14:00:00Z`);
  await run(`cancel ${jobOf(text, "youtube")}`);
  expect((await run("pause --all")).text).toMatch(/paused: @x, @x/);
  pc.clock.advance(300);
  expect((await run("run")).code).toBe(0);
  expect(pc.state.requests).toHaveLength(0);
  await run("resume");
  await run("run");
  expect(pc.state.youtube).toHaveLength(0);
  expect(pc.state.tiktok).toBe(1);
});

test("a video that changed after being queued never leaves", async () => {
  await connect("youtube");
  await run(`queue ${ids[0]} --at 2026-12-31T14:00:00Z`);
  writeFileSync(join(root, `workspace/renders/${ids[0]}/v1/master.mp4`), "another");
  pc.clock.advance(11);
  const { text } = await run("run");
  expect(text).toMatch(/not the video that passed QA/);
  expect(pc.state.youtube).toHaveLength(0);
});

test("a command that is not complete is not guessed", () => {
  const parse = (text: string) => parsePublish(text.split(" "));
  for (const bad of [
    "queue var_1",
    "cancel",
    "pause",
    "list var_1",
    "cancel job_1 --url https://x.com",
    "now",
  ])
    expect(parse(bad), bad).toBeNull();
  expect(parse("run --wait --local")).toMatchObject({ wait: true, takeOver: true });
});

test("cloud queue uploads a shared MP4 once and deletes it if enqueue fails", async () => {
  const { database } = await import("../../../publisher/test/setup.js");
  const d1 = database();
  try {
    writeCloud(root);
    await pc.secrets.set("cloudflare-token", DECOY);
    const uploads: string[] = [];
    const deletes: string[] = [];
    let failEnqueue = false;
    const cloudFetch: typeof fetch = async (url, init = {}) => {
      if (url.toString().includes("/d1/")) {
        const { sql, params } = JSON.parse(String(init.body));
        if (failEnqueue && String(sql).startsWith("INSERT INTO publish_jobs"))
          return Response.json({ success: false, errors: [{ message: "d1 down" }] });
        return Response.json({ success: true, result: [{ results: d1.prepare(sql).all(...params) }] });
      }
      if (init.method === "PUT") {
        uploads.push(String(url));
        return Response.json({ success: true });
      }
      if (init.method === "DELETE") {
        deletes.push(String(url));
        return Response.json({ success: true });
      }
      return Response.json({ success: true, result: [{ size: 1 }], result_info: { is_truncated: false } });
    };
    const tools = { ...pc.tools, fetch: cloudFetch };
    const store = await openStore(root, pc.secrets, cloudFetch);
    const key = await tokenKey(pc.secrets);
    await addAccount(store.sql, key, "instagram");
    await addAccount(store.sql, key, "tiktok");

    const options = parsePublish(`queue ${ids[0]} --at 2026-12-31T14:00:00Z`.split(" "));
    if (!options) throw new Error("invalid");
    expect(await publish(options, root, pc.print, tools)).toBe(0);
    expect(uploads).toHaveLength(1);
    expect(deletes).toHaveLength(0);

    // A fresh variant whose first enqueue fails must not leave an orphan in R2.
    d1.exec("DELETE FROM publish_jobs");
    failEnqueue = true;
    await expect(publish(options, root, pc.print, tools)).rejects.toThrow(/d1 down/);
    expect(uploads).toHaveLength(2);
    expect(deletes).toHaveLength(1);
  } finally {
    d1.close();
  }
});
