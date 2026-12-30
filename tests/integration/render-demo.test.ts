import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { storyManifest } from "../../packages/contracts/test/fixtures.js";
import type { narrate } from "../../packages/studio/src/audio/tts/narrate.js";
import { renderVariant } from "../../packages/studio/src/commands/render.js";
import { ffmpeg, mediaDuration } from "../../packages/studio/src/ffmpeg.js";

const REPO = join(import.meta.dirname, "../..");
let root: string;

/** Fake voice: noise as long as the sentence would be. */
const fakeVoice =
  (secondsPerLetter: number): typeof narrate =>
  async (folder, _engine, lines) =>
    lines.map(({ text }, i) => {
      const wav = join(folder, "workspace", `voice-${i}.wav`);
      const end = text.length * secondsPerLetter;
      ffmpeg(["-y", "-f", "lavfi", "-i", "anoisesrc=c=pink:r=24000", "-t", String(end), wav]);
      return { wav, words: [{ word: text, start: 0, end }] };
    });

const demo = () => {
  const manifest = JSON.parse(readFileSync(join(REPO, "tests/fixtures/manifests/demo-es.json"), "utf8"));
  manifest.audio.music_track = "assets/music/test.wav";
  return manifest;
};

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "vs-demo-"));
  for (const dir of ["compositions", "assets"]) cpSync(join(REPO, dir), join(root, dir), { recursive: true });
  for (const dir of ["workspace", "assets/music"]) mkdirSync(join(root, dir), { recursive: true });
  const track = join(root, "assets/music/test.wav");
  ffmpeg(["-f", "lavfi", "-i", "anoisesrc=c=brown", "-t", "5", track]);
  const file = join(root, "assets/licenses.json");
  const licenses = JSON.parse(readFileSync(file, "utf8"));
  const sha256 = createHash("sha256").update(readFileSync(track)).digest("hex");
  licenses["music/test.wav"] = { license: "MIT", source: "test", sha256, added: "2026-12-30" };
  writeFileSync(file, JSON.stringify(licenses));
});
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

test("the demo manifest produces a master that passes QA", async () => {
  const { mp4, report } = await renderVariant(root, demo(), null, fakeVoice(0.05));
  expect(report.checks.filter((c) => c.status !== "pass")).toMatchObject([
    { id: "banned_words", status: "warn", measured: "no brief" },
  ]);
  const total = demo().scenes.reduce((sum: number, s: { duration_sec: number }) => sum + s.duration_sec, 0);
  expect(mediaDuration(join(root, mp4))).toBeCloseTo(total, 1);
  expect(existsSync(join(root, mp4, "../qa.json"))).toBe(true);
  expect(existsSync(join(root, mp4, "../mix.mkv"))).toBe(false);
}, 300_000);

test("fails before rendering if the voice does not fit or the content is not valid", async () => {
  await expect(renderVariant(root, demo(), null, fakeVoice(0.2))).rejects.toThrow(
    /sc_hook: .*duration_sec ≥/,
  );
  const unbacked = demo();
  unbacked.scenes[0].claim_ids = ["claim_inventado"];
  await expect(renderVariant(root, unbacked, null, fakeVoice(0.05))).rejects.toThrow("claims_backed");
}, 60_000);

test("each line of a story is voiced by its character", async () => {
  const asked: string[] = [];
  const voice: typeof narrate = async (_root, _engine, lines) => {
    asked.push(...lines.map((line) => line.voiceId));
    throw new Error("enough");
  };
  await expect(renderVariant(root, storyManifest(), null, voice)).rejects.toThrow("enough");
  expect(asked).toEqual(["voice_b", "voice_l"]);
});
