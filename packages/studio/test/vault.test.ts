import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { addTrack, listTracks } from "../src/audio/vault.js";
import { run } from "../src/cli.js";
import { ffmpeg } from "../src/ffmpeg.js";
import { measureLoudness } from "../src/master/measure.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "vs-vault-"));
  mkdirSync(join(dir, "workspace"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

const registry = () => join(dir, "workspace", "music", "licenses.json");
const entries = () => JSON.parse(readFileSync(registry(), "utf8"));

/** Test music: a pulsing chord, with silence at the end if requested. */
function song(name: string, { seconds = 25, silence = 0, hz = 220 } = {}): string {
  const tone = `aevalsrc='0.5*sin(${hz}*2*PI*t)*(0.6+0.4*sin(4*PI*t))':d=${seconds}:s=48000,apad=pad_dur=${silence}`;
  ffmpeg(["-f", "lavfi", "-i", tone, "-ac", "2", join(dir, "workspace", name)]);
  return `workspace/${name}`;
}

const instrumental = async () => ({ text: "", words: [], voice: [], speech: false });
const info = { mood: "upbeat", bpm: 120, source: "ACE-Step 1.5" } as const;

test("a track goes in normalized, without the trailing silence and with its registry entry", async () => {
  const path = await addTrack(dir, song("a.wav", { silence: 5 }), info, instrumental);
  expect(path).toMatch(/^workspace\/music\/upbeat-120-[a-f0-9]{8}\.m4a$/);
  expect(entries()[path.slice("workspace/".length)]).toMatchObject({ ...info, license: "MIT" });
  const [track] = listTracks(dir, {});
  expect(track?.duration_sec).toBeGreaterThan(24.5);
  expect(track?.duration_sec).toBeLessThan(26);
  expect(Math.abs(measureLoudness(join(dir, path)).lufs + 16)).toBeLessThanOrEqual(1);
}, 30_000);

test("with a voice in either language it is not added", async () => {
  const sung = async (_: string, locale: "es" | "en") => ({
    text: "la",
    words: [],
    voice: [],
    speech: locale === "en",
  });
  await expect(addTrack(dir, song("a.wav"), info, sung)).rejects.toThrow("seems to contain a voice");
  expect(listTracks(dir, {})).toEqual([]);
}, 30_000);

test("a track that is too short once the silence is removed is not added", async () => {
  const path = song("a.wav", { seconds: 5, silence: 25 });
  await expect(addTrack(dir, path, info, instrumental)).rejects.toThrow("lasts 5");
}, 30_000);

test("the list filters by mood and tempo and leaves out altered or unlicensed tracks", async () => {
  const good = await addTrack(dir, song("a.wav"), info, instrumental);
  await addTrack(dir, song("b.wav", { hz: 330 }), { ...info, mood: "chill", bpm: 90 }, instrumental);
  const changed = await addTrack(dir, song("c.wav", { hz: 440 }), { ...info, bpm: 115 }, instrumental);
  appendFileSync(join(dir, changed), "x");
  const banned = await addTrack(dir, song("d.wav", { hz: 550 }), { ...info, bpm: 116 }, instrumental);
  const all = entries();
  all[banned.slice("workspace/".length)].license = "CC-BY-NC-4.0";
  writeFileSync(registry(), JSON.stringify(all));
  writeFileSync(join(dir, "workspace", "music", "unregistered.m4a"), "x");

  expect(listTracks(dir, { mood: "upbeat", bpm: [110, 125] }).map((t) => t.path)).toEqual([good]);
  expect(listTracks(dir, {})).toHaveLength(2);

  const lines: string[] = [];
  const list = ["vault", "list", "--mood", "upbeat", "--bpm", "110-125"];
  expect(await run(list, dir, (line) => lines.push(line))).toBe(0);
  expect(JSON.parse(lines.join("\n"))).toMatchObject([{ path: good, mood: "upbeat", bpm: 120 }]);
}, 60_000);

test.each([
  [["vault"]],
  [["vault", "list", "--mood", "sad"]],
  [["vault", "list", "--bpm", "fast"]],
  [["vault", "add", "workspace/a.wav", "--mood", "upbeat"]],
])("incorrect usage: %j", async (args) => {
  expect(await run(args, dir, () => undefined)).toBe(2);
});
