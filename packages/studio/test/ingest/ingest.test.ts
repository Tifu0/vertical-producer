import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { ffmpeg } from "../../src/ffmpeg.js";
import { ingest, openSource, type Tools } from "../../src/ingest/index.js";
import { findShots } from "../../src/ingest/probe.js";

let dir: string;
let root: string;
const video = () => join(dir, "mi vídeo.mp4");
const tools = () =>
  ({
    transcribe: vi.fn<Tools["transcribe"]>(async () => ({
      text: "",
      words: [{ word: "Hola\u202e.", start: 0.1, end: 0.6 }],
      voice: [{ start: 0.05, end: 0.65 }],
      speech: true,
    })),
    detectFaces: vi.fn<Tools["detectFaces"]>(async () => [{ at: 0, faces: [] }]),
    download: vi.fn<Tools["download"]>(),
  }) satisfies Tools;
const own = { rights: "own", rightsNote: null, locale: "es" } as const;
const sha = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "vs ingest "));
  // Two flat shots: a single change, at second 2.
  const color = (c: string) => ["-f", "lavfi", "-t", "2", "-i", `color=${c}:s=320x180:r=30`];
  ffmpeg([
    ...[...color("red"), ...color("blue"), "-f", "lavfi", "-t", "4", "-i", "sine=f=300"],
    ...["-filter_complex", "[0][1]concat=n=2[v]", "-map", "[v]", "-map", "2:a", video()],
  ]);
});
beforeEach(() => {
  root = mkdtempSync(join(dir, "root-"));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("stores the facts of the video as untrusted data and leaves the original alone", async () => {
  const before = sha(video());
  const source = await ingest(root, { ...own, ref: video() }, tools());
  expect(sha(video())).toBe(before);
  expect(source).toMatchObject({
    trust: "untrusted",
    sha256: before,
    title: "mi vídeo",
    rights: "own",
    width: 320,
    height: 180,
    shots: [2],
  });
  expect(source.duration_sec).toBeCloseTo(4, 1);
  const part = JSON.parse(readFileSync(join(root, "workspace/sources", before, "outline-1.json"), "utf8"));
  expect(part).toEqual({
    trust: "untrusted",
    part: 1,
    parts: 1,
    lines: [{ start: 0.1, end: 0.6, text: "Hola." }],
  });
  expect(openSource(root, before)).toMatchObject({ words: [{ word: "Hola." }], faces: [{ at: 0 }] });
  expect(openSource(root, before).voice).toEqual([{ start: 0.05, end: 0.65 }]);
});

test("a shot change is found even if the picture format changes with it", () => {
  const [small, large, joined] = ["small.ts", "large.ts", "joined.ts"].map((name) => join(dir, name));
  const make = (color: string, size: string, file = "") =>
    ffmpeg(["-f", "lavfi", "-t", "2", "-i", `color=${color}:s=${size}:r=30`, "-c:v", "libx264", file]);
  make("red", "320x180", small);
  make("blue", "640x360", large);
  ffmpeg(["-i", `concat:${small}|${large}`, "-c", "copy", joined ?? ""]);
  const [shot, ...rest] = findShots(joined ?? "");
  expect(shot).toBeCloseTo(2, 0);
  expect(rest).toEqual([]);
});

test("the second ingest uses the cache", async () => {
  const t = tools();
  const first = await ingest(root, { ...own, ref: video() }, t);
  expect(await ingest(root, { ...own, ref: video() }, t)).toEqual(first);
  expect(t.transcribe).toHaveBeenCalledTimes(1);
  expect(t.detectFaces).toHaveBeenCalledTimes(1);
});

test("if a step fails, the next attempt does not repeat what was already done", async () => {
  const t = tools();
  t.detectFaces.mockRejectedValueOnce(new Error("no memory"));
  await expect(ingest(root, { ...own, ref: video() }, t)).rejects.toThrow("no memory");
  await ingest(root, { ...own, ref: video() }, t);
  expect(t.transcribe).toHaveBeenCalledTimes(1);
});

test("a URL is downloaded once", async () => {
  const t = tools();
  t.download.mockImplementation(async (_url, folder) => {
    const file = join(folder, "download.mp4");
    writeFileSync(file, readFileSync(video()));
    return { file, title: "Título\u200b remoto" };
  });
  const options = { ...own, ref: "https://example.com/v" };
  const source = await ingest(root, options, t);
  expect(source.title).toBe("Título remoto");
  expect(await ingest(root, options, t)).toEqual(source);
  expect(t.download).toHaveBeenCalledTimes(1);
});

test("rejects a video without sound, a missing file and an unexplained license", async () => {
  const mute = join(dir, "mute.mp4");
  ffmpeg(["-y", "-i", video(), "-an", "-c", "copy", mute]);
  await expect(ingest(root, { ...own, ref: mute }, tools())).rejects.toThrow("no sound");
  await expect(ingest(root, { ...own, ref: join(dir, "nope.mp4") }, tools())).rejects.toThrow("not found");
  await expect(ingest(root, { ...own, rights: "licensed", ref: video() }, tools())).rejects.toThrow("--note");
});

test("opening a source checks that the original is still the same file", async () => {
  const copy = join(root, "copy.mp4");
  writeFileSync(copy, readFileSync(video()));
  const { sha256 } = await ingest(root, { ...own, ref: copy }, tools());
  renameSync(copy, `${copy}.old`);
  expect(() => openSource(root, sha256)).toThrow("not found");
  writeFileSync(copy, "another thing");
  expect(() => openSource(root, sha256)).toThrow("changed");
  expect(() => openSource(root, "0".repeat(64))).toThrow("vs ingest");
});
