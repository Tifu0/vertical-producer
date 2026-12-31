import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { manifest } from "../../contracts/test/fixtures.js";
import type { narrate } from "../src/audio/tts/narrate.js";
import { fitManifest, parseFit } from "../src/commands/fit.js";
import { cleanCache, parseGc } from "../src/commands/gc.js";
import { ffmpeg } from "../src/ffmpeg.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "vs-fit-gc-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

const voice: typeof narrate = async (folder, _engine, lines) => {
  mkdirSync(join(folder, "workspace"), { recursive: true });
  const wav = join(folder, "workspace/take.wav");
  ffmpeg(["-y", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono", "-t", "5.2", wav]);
  return lines.map(() => ({ wav, words: [] }));
};

test("vs fit updates duration_sec and sfx offsets, writing only when requested", async () => {
  const m = manifest();
  m.scenes[0].sfx = [{ asset: "assets/sfx/tap.wav", offset_sec: 1, gain_db: -6 }];
  const file = join(root, "m.json");
  writeFileSync(file, JSON.stringify(m));

  const out: string[] = [];
  await fitManifest(root, { manifest: file, write: false }, voice, (line) => out.push(line));
  expect(JSON.parse(out.join("\n")).scenes[0]).toMatchObject({
    duration_sec: 5.6,
    sfx: [{ asset: "assets/sfx/tap.wav", offset_sec: 1.4, gain_db: -6 }],
  });
  expect(JSON.parse(readFileSync(file, "utf8")).scenes[0].duration_sec).toBe(4);

  await fitManifest(root, { manifest: file, write: true }, voice, () => {});
  expect(JSON.parse(readFileSync(file, "utf8")).scenes[0].duration_sec).toBe(5.6);

  expect(parseFit(["m.json", "--write"])).toEqual({ manifest: "m.json", write: true });
  expect(parseFit(["m.json", "extra"])).toBeNull();
});

test("vs gc deletes only stale cache files and respects --dry-run", () => {
  const old = new Date(Date.now() - 20 * 24 * 3_600_000);
  const put = (rel: string, data: string, stale: boolean) => {
    const full = join(root, rel);
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, data);
    if (stale) utimesSync(full, old, old);
    return full;
  };
  const staleScene = put("workspace/cache/scenes/old.mp4", "x".repeat(2048), true);
  const freshScene = put("workspace/cache/scenes/new.mp4", "y".repeat(2048), false);
  const lufs = put("workspace/cache/lufs.json", "{}", true);
  const render = put("workspace/renders/var_1/v1/master.mp4", "z".repeat(2048), true);
  const music = put("workspace/music/track.m4a", "m".repeat(2048), true);

  const dry = cleanCache(root, { days: 14, dryRun: true });
  expect(dry).toMatchObject({ files: 1, bytes: 2048 });
  expect(existsSync(staleScene)).toBe(true);

  const done = cleanCache(root, { days: 14, dryRun: false });
  expect(done).toMatchObject({ files: 1, bytes: 2048 });
  expect(existsSync(staleScene)).toBe(false);
  expect(existsSync(freshScene)).toBe(true);
  expect(existsSync(lufs)).toBe(true);
  expect(existsSync(render)).toBe(true);
  expect(existsSync(music)).toBe(true);

  expect(parseGc(["--dry-run", "--days", "7"])).toEqual({ dryRun: true, days: 7 });
  expect(parseGc(["--days", "0"])).toBeNull();
  expect(parseGc(["extra"])).toBeNull();
});
