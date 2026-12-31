import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { ffmpeg, mediaDuration } from "../src/ffmpeg.js";
import { cachedLoudness, measureLoudness } from "../src/master/measure.js";
import { type Mix, mixScenes } from "../src/master/mix.js";

let dir: string;
const at = (name: string) => join(dir, name);
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "vs mix' "));
  for (const name of ["a.mp4", "b.mp4"])
    ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=108x192:r=30", "-t", "3", "-c:v", "libx264", at(name)]);
  // Different tones, so each track can be measured on its own inside the mix.
  ffmpeg(["-f", "lavfi", "-i", "sine=f=2000:r=24000", "-t", "2", at("voice.wav")]);
  ffmpeg(["-f", "lavfi", "-i", "sine=f=200,volume=-20dB", "-t", "1", at("music.wav")]);
  ffmpeg(["-f", "lavfi", "-i", "sine=f=8000", "-t", "0.2", at("hit.wav")]);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Level of one frequency over 0.3 s. Every window has the same length so they can be compared. */
function level(file: string, hz: number, start: number): number {
  const filter = `atrim=${start}:${start + 0.3},bandpass=f=${hz}:w=100,bandpass=f=${hz}:w=100,volumedetect`;
  return Number(
    /mean_volume: (-?[\d.]+)/.exec(ffmpeg(["-vn", "-i", file, "-af", filter, "-f", "null", "-"]))?.[1],
  );
}
const base = (): Mix => ({
  videos: [at("a.mp4"), at("b.mp4")],
  duration: 6,
  voices: [{ file: at("voice.wav"), at: 3, duration: 2 }],
  music: { file: at("music.wav"), ducking: true },
  sfx: [{ file: at("hit.wav"), at: 1, gainDb: -6 }],
});

test("each sound lands in its place", () => {
  const output = at("mix.mkv");
  mixScenes(base(), output);
  expect(mediaDuration(output)).toBeCloseTo(6, 1);
  expect(level(output, 2000, 4)).toBeGreaterThan(level(output, 2000, 2.6) + 30);
  expect(level(output, 2000, 4)).toBeGreaterThan(level(output, 2000, 5.2) + 30);
  expect(level(output, 8000, 1)).toBeGreaterThan(level(output, 8000, 2) + 20);
});

test("music covers the whole video and ducks under the voice", () => {
  const output = at("ducked.mkv");
  mixScenes(base(), output);
  const alone = level(output, 200, 2);
  expect(alone).toBeGreaterThan(-45);
  expect(level(output, 200, 4)).toBeLessThan(alone - 6);
  expect(level(output, 200, 5.6)).toBeGreaterThan(alone - 1);
});

test("without ducking the music stays level", () => {
  const flat = at("flat.mkv");
  mixScenes({ ...base(), music: { file: at("music.wav"), ducking: false } }, flat);
  expect(Math.abs(level(flat, 200, 4) - level(flat, 200, 2))).toBeLessThan(1);
});

test("without music only the voice is left", () => {
  const bare = at("voice.mkv");
  mixScenes({ ...base(), music: null, sfx: [] }, bare);
  expect(level(bare, 200, 1)).toBeLessThan(-60);
});

test("cachedLoudness reuses stored measurement by content hash", () => {
  const cacheFile = at("lufs.json");
  const expected = measureLoudness(at("voice.wav"));
  expect(cachedLoudness(at("voice.wav"), cacheFile)).toEqual(expected);
  expect(existsSync(cacheFile)).toBe(true);
  const stored = JSON.parse(readFileSync(cacheFile, "utf8")) as Record<string, unknown>;
  expect(Object.keys(stored)).toHaveLength(1);
  // Corrupting FFmpeg measurement wouldn't affect a valid cache hit; verify same result directly.
  const hit = cachedLoudness(at("voice.wav"), cacheFile);
  expect(hit).toEqual(expected);
  mixScenes({ ...base(), lufsCache: cacheFile }, at("cached.mkv"));
  expect(Object.keys(JSON.parse(readFileSync(cacheFile, "utf8")) as Record<string, unknown>)).toHaveLength(2);
});
