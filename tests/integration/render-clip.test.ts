import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { renderVariant } from "../../packages/studio/src/commands/render.js";
import { sheet } from "../../packages/studio/src/commands/sheet.js";
import { ffmpeg, ffprobe, mediaDuration } from "../../packages/studio/src/ffmpeg.js";
import { ingest, type Source } from "../../packages/studio/src/ingest/index.js";

const REPO = join(import.meta.dirname, "../..");
let root: string;
let source: Source;

const noVoice = () => Promise.reject(new Error("a clip needs no voice"));
const manifest = (inSec: number, outSec: number) => {
  const demo = JSON.parse(readFileSync(join(REPO, "tests/fixtures/manifests/demo-es.json"), "utf8"));
  const clip = (id: string, start: number, end: number, layout: string, crops: object[]) => ({
    id,
    renderer: "clip",
    duration_sec: end - start,
    caption_text: "Esto es una prueba de recorte. Los subtítulos van encima del vídeo.",
    source_sha256: source.sha256,
    ...{ in_sec: start, out_sec: end, layout, crops, tts_spoken_text: null },
  });
  const screen = { x: 0, y: 0, w: 1920, h: 1080 };
  return {
    ...demo,
    variant_id: "var_clip_test",
    mode: "source_clip",
    visual_archetype: "active_clip",
    compliance: { ...demo.compliance, ai_facts: ["script_or_copy"] },
    audio: { ...demo.audio, tts: null, music_track: null },
    scenes: [
      clip("sc_track", inSec, outSec, "face_track", [{ ...screen, x: 1920 }]),
      clip("sc_both", 5, 7, "screen_over_cam", [screen, { ...screen, x: 1920 }]),
    ],
  };
};

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "vs clip "));
  for (const dir of ["compositions", "assets"]) cpSync(join(REPO, dir), join(root, dir), { recursive: true });
  mkdirSync(join(root, "workspace"));
  const video = join(root, "dual.mp4");
  ffmpeg([
    ...["-f", "lavfi", "-i", "testsrc2=s=3840x1080:r=30", "-f", "lavfi", "-i", "anoisesrc=c=pink"],
    ...["-t", "8", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", video],
  ]);
  source = await ingest(
    root,
    { ref: video, rights: "own", rightsNote: null, locale: "es" },
    {
      transcribe: async () => ({
        text: "",
        words: [{ word: "prueba", start: 1, end: 2 }],
        voice: [],
        speech: true,
      }),
      detectFaces: async () => [{ at: 1, faces: [{ x: 3400, y: 300, w: 200, h: 200, score: 0.9 }] }],
      download: () => Promise.reject(new Error("no network")),
    },
  );
}, 60_000);
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

test("two sections of a dual recording give a master that passes QA", async () => {
  const { mp4, report } = await renderVariant(root, manifest(0.5, 3.5), null, noVoice);
  expect(report.checks.filter((c) => c.status !== "pass")).toMatchObject([{ id: "banned_words" }]);
  expect(mediaDuration(join(root, mp4))).toBeCloseTo(5, 1);
}, 120_000);

test("an edited section is shorter and a section without changes gives a warning", async () => {
  const edited = manifest(0.5, 7);
  const [first] = edited.scenes;
  const cuts = [{ from_sec: 2.5, to_sec: 3.5 }];
  const zooms = [{ from_sec: 5, to_sec: 6, style: "hit" }];
  const inserts = [
    { kind: "figure", from_sec: 3.6, to_sec: 4.6, text: "17.400 €", label: "En bolsa", trend: "up" },
  ];
  const popups = [{ at_sec: 6.2, text: "-50 %", emoji: "📉" }];
  Object.assign(first, { cuts, zooms, popups, inserts, duration_sec: 5.5, hook_title: "Un título" });
  if (first) first.caption_text = "Esto es una prueba de recorte: 17.400 € en bolsa.";
  edited.scenes = [first];
  const { mp4, report } = await renderVariant(root, edited, null, noVoice);
  expect(report.checks.filter((c) => c.status !== "pass")).toMatchObject([{ id: "banned_words" }]);
  expect(mediaDuration(join(root, mp4))).toBeCloseTo(5.5, 1);

  const plain = manifest(0.5, 7);
  plain.scenes = plain.scenes.slice(0, 1);
  const { report: still } = await renderVariant(root, plain, null, noVoice);
  expect(still.checks.find((c) => c.id === "visual_pace")).toMatchObject({ status: "warn", measured: 6.5 });
  expect(still.verdict).toBe("pass");
}, 120_000);

test("a contact sheet near the end still has its 12 frames", async () => {
  const lines: string[] = [];
  await sheet({ sha256: source.sha256, at: 7.9 }, root, (line) => lines.push(line));
  expect(lines[1]).toContain("from 5.00 s");
  const { streams } = JSON.parse(ffprobe(join(root, lines[0] ?? "")));
  expect([streams[0].width, streams[0].height]).toEqual([1920, 408]);
  await sheet({ sha256: source.sha256, start: 1, end: 7 }, root, (line) => lines.push(line));
  expect(lines[3]).toBe("12 frames by rows, from 1.00 s, one every 0.50 s");
});

test("a cut inside a word stops before rendering", async () => {
  await expect(renderVariant(root, manifest(1.5, 3.5), null, noVoice)).rejects.toThrow(
    /sc_track: in_sec 1.5 splits "prueba"/,
  );
});
