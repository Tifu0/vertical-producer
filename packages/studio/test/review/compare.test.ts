import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, expect, test } from "vitest";
import { manifest } from "../../../contracts/test/fixtures.js";
import { approve } from "../../src/commands/approve.js";
import { localizeVariant } from "../../src/commands/localize.js";
import { review } from "../../src/commands/review.js";
import { ffmpeg } from "../../src/ffmpeg.js";
import { connectManual } from "../../src/publishing/accounts.js";
import { openStore, tokenKey } from "../../src/publishing/store.js";
import { withPage } from "../../src/render/page.js";
import { comparePage } from "../../src/review/compare.js";
import { fakePc } from "../publishing/fixture.js";
import { fakeRender, newRoot, reviewBatch } from "./fixture.js";

let root: string;
beforeEach(() => {
  root = newRoot();
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

test("the page works from the disk: only the last video played goes on, and nothing is requested outside", async () => {
  const hostile = '<img src="https://evil.example/x.png" onerror="document.title=1">';
  const folder = join(root, "page");
  mkdirSync(folder);
  const tone = ["-f", "lavfi", "-i", "sine=d=5", "-f", "lavfi", "-i", "color=s=108x192:d=5"];
  ffmpeg(["-y", ...tone, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", join(folder, "a.mp4")]);
  const m = manifest();
  m.scenes[0].caption_text = hostile;
  m.platform_copy.youtube.title = hostile;
  const { report } = await fakeRender()(root, m);
  const candidate = { manifest: m, report, src: "a.mp4" };
  writeFileSync(join(folder, "p.html"), comparePage(hostile, [candidate, candidate, candidate]));

  const seen = await withPage(async (page) => {
    const requests: string[] = [];
    page.on("request", (request) => requests.push(request.url()));
    await page.goto(pathToFileURL(join(folder, "p.html")).href);
    const paused = await page.evaluate(async () => {
      const videos = [...document.querySelectorAll("video")];
      for (const video of videos.slice(0, 2)) {
        video.muted = true;
        await video.play();
      }
      await new Promise((done) => setTimeout(done, 50));
      return videos.map((video) => video.paused);
    });
    return { paused, requests, images: await page.locator("img").count(), h2: await page.textContent("h2") };
  });
  expect(seen.paused).toEqual([true, false, true]);
  expect(seen.requests.filter((url) => !url.startsWith("file:"))).toEqual([]);
  expect(seen.images).toBe(0);
  expect(seen.h2).toContain(hostile);
});

test("review shows the three variants with their warnings and labels", async () => {
  const { batch, ids } = await reviewBatch(root);
  const lines: string[] = [];
  expect(await review(batch, root, (line) => lines.push(line))).toBe(0);
  const html = readFileSync(join(root, lines[0] ?? ""), "utf8");
  for (const text of ["Gancho pain_point", "12.0 s", "visual_pace: 4.2 s", "Instagram, TikTok", ids[2]])
    expect(html).toContain(text);
  expect(JSON.parse(lines[1] ?? "")).toMatchObject({ variant_id: ids[0], version: 1 });
});

test("a video that is not the one that passed QA is not shown", async () => {
  const { batch, ids } = await reviewBatch(root);
  writeFileSync(join(root, `workspace/renders/${ids[1]}/v1/master.mp4`), "another");
  await expect(review(batch, root, () => {})).rejects.toThrow(/not the video that passed QA/);
  await expect(review("bat_nope", root, () => {})).rejects.toThrow(/unknown/);
});

test("review surfaces a held English variant on an approved batch", async () => {
  const { batch, ids } = await reviewBatch(root);
  const pc = fakePc(root);
  const { sql, close } = await openStore(root, pc.secrets, pc.tools.fetch);
  await connectManual(
    { ...pc.tools, sql, key: () => tokenKey(pc.secrets) },
    "x",
    { profile: "prof_a11", locale: "en" },
    "@clips_en",
  );
  close();
  await approve(
    String(ids[0]),
    root,
    () => {},
    async () => {},
  );
  const wav = join(root, "workspace/take.wav");
  ffmpeg(["-y", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono", "-t", "2.5", wav]);
  const texts = {
    "/scenes/0/caption_text": "Hook",
    "/scenes/0/tts_spoken_text": "Hook.",
    "/scenes/1/caption_text": "End",
    "/scenes/1/tts_spoken_text": "End.",
    "/platform_copy/youtube/title": "T",
    "/platform_copy/youtube/description": "D",
    "/platform_copy/instagram/caption": "C",
    "/platform_copy/tiktok/caption": "C",
    "/platform_copy/x/text": "Hello",
  };
  await localizeVariant(
    root,
    { id: String(ids[0]), texts, hold: true },
    {
      render: fakeRender(),
      voice: async (_r, _e, lines) => lines.map(() => ({ wav, words: [] })),
      secrets: pc.secrets,
    },
    () => {},
  );
  const lines: string[] = [];
  expect(await review(batch, root, (line) => lines.push(line))).toBe(0);
  expect(lines[0]).toContain("english.html");
  expect(JSON.parse(lines[1] ?? "")).toMatchObject({ variant_id: `${ids[0]}_en`, version: 1 });
});
