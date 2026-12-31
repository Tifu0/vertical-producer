import { cpSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VariantManifest } from "@vs/contracts";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { ClipScene } from "../../src/clip/layout.js";
import { blurBehind, clipProblems, renderClip } from "../../src/clip/render.js";
import { ffmpeg, ffmpegBytes, mediaDuration } from "../../src/ffmpeg.js";
import type { Source } from "../../src/ingest/index.js";

const REPO = join(import.meta.dirname, "../../../..");
let root: string;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "vs-render-"));
  for (const dir of ["compositions", "assets"]) cpSync(join(REPO, dir), join(root, dir), { recursive: true });
});
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

test("after two removed pauses the picture and the sound are still together", async () => {
  const file = join(root, "flash.mp4");
  // A white flash and a beep at the same time, at second 5.
  const picture = "color=black:s=320x568:r=25:d=7,drawbox=c=white:t=fill:enable='between(t,5,5.48)'";
  const sound = "aevalsrc='if(between(t,5,5.5),0.5*sin(2000*t),0)':s=44100:d=7";
  ffmpeg(["-f", "lavfi", "-i", picture, "-f", "lavfi", "-i", sound, "-pix_fmt", "yuv420p", file]);
  const scene: ClipScene = {
    ...{ id: "sc_test", renderer: "clip", caption_text: "a", claim_ids: [], sfx: [], tts_spoken_text: null },
    ...{ source_sha256: "0".repeat(64), in_sec: 0.5, out_sec: 6.5, layout: "face_track", crops: [] },
    ...{ zooms: [], inserts: [], popups: [], key_words: [], hook_title: null, duration_sec: 3.32 },
    cuts: [
      { from_sec: 1.01, to_sec: 2.03 },
      { from_sec: 3, to_sec: 4.66 },
    ],
  };
  const source: Source = {
    ...{
      trust: "untrusted" as const,
      sha256: scene.source_sha256,
      file,
      bytes: 0,
      modified_ms: 0,
      url: null,
    },
    ...{ title: "", rights: "own" as const, rights_note: null, locale: "es" as const, shots: [] },
    ...{ duration_sec: 7, width: 320, height: 568 },
  };
  const opened = { source, words: [], voice: [], faces: [] };
  const { video, audio } = await renderClip(root, scene, 30, opened);

  const log = (input: string, filter: string[]) => ffmpeg(["-i", input, ...filter, "-f", "null", "-"]);
  const flash = /black_end:([\d.]+)/.exec(log(video, ["-vf", "crop=1080:400:0:0,blackdetect=d=0.2"]));
  const beep = /silence_end: ([\d.]+)/.exec(log(audio, ["-af", "silencedetect=n=-40dB:d=0.2"]));
  // 5 - 0.5 of the start - 31 and 50 frames of the pauses.
  expect(Number(flash?.[1])).toBeCloseTo(1.8, 2);
  expect(Math.abs(Number(flash?.[1]) - Number(beep?.[1]))).toBeLessThan(0.05);
  expect(Math.abs(mediaDuration(video) - mediaDuration(audio))).toBeLessThan(0.02);

  // Removing the cached audio must invalidate the cache hit instead of returning a missing path.
  rmSync(audio);
  const rebuilt = await renderClip(root, scene, 30, opened);
  expect(existsSync(rebuilt.audio)).toBe(true);
}, 60_000);

test("a popup cannot share its place with the title", () => {
  const scene = VariantManifest.shape.scenes.element.parse({
    ...{ id: "sc_test", renderer: "clip", caption_text: "a", tts_spoken_text: null, duration_sec: 6 },
    ...{ source_sha256: "0".repeat(64), in_sec: 0, out_sec: 6, layout: "face_track" },
    ...{ hook_title: "Un título", popups: [{ at_sec: 2, emoji: "🔥" }] },
  }) as ClipScene;
  const source = { ...{ duration_sec: 7, width: 320, height: 568, shots: [] } } as unknown as Source;
  expect(clipProblems(scene, { source, words: [], voice: [], faces: [] }, 30)[0]).toContain("popups");
});

test("an insert covers the picture only during its frames", async () => {
  const file = join(root, "white.mp4");
  const sound = ["-f", "lavfi", "-i", "anoisesrc=c=pink"];
  const picture = ["-f", "lavfi", "-i", "color=0xff4040:s=320x568:r=30"];
  ffmpeg([...picture, ...sound, "-t", "4", "-pix_fmt", "yuv420p", file]);
  const scene = VariantManifest.shape.scenes.element.parse({
    ...{ id: "sc_test", renderer: "clip", caption_text: "a", tts_spoken_text: null, duration_sec: 3 },
    ...{ source_sha256: "0".repeat(64), in_sec: 0, out_sec: 4, layout: "face_track" },
    cuts: [{ from_sec: 0.5, to_sec: 1.5 }],
    inserts: [{ kind: "figure", from_sec: 2, to_sec: 3, text: "Sí", label: "Un dato" }],
  }) as ClipScene;
  const source = { sha256: scene.source_sha256, file, duration_sec: 4, width: 320, height: 568, shots: [] };
  const opened = { source: source as unknown as Source, words: [], voice: [], faces: [] };
  const { video } = await renderClip(root, scene, 30, opened);
  // The bottom of the frame, where there is never any text.
  const pixel = "crop=100:100:900:1800,scale=1:1,format=rgb24";
  const bytes = [...ffmpegBytes(["-i", video, "-vf", pixel, "-f", "rawvideo", "pipe:1"])];
  const red = bytes.filter((_, i) => i % 3 === 0);
  const covered = red.flatMap((light, frame) => (light < 160 ? [frame] : []));
  expect([covered[0], covered.at(-1), covered.length]).toEqual([30, 59, 30]);
  // Behind a figure the video goes on, blurred and darker.
  const [r = 0, , b = 0] = bytes.slice(45 * 3);
  expect(r).toBeGreaterThan(b * 2);
}, 60_000);

test("the blurred video of a late insert does not fill the memory", () => {
  const graph = `[0:v]null[a];${blurBehind("a", "b", 400, 15)}`;
  const video = ["-f", "lavfi", "-i", "testsrc2=s=1080x1920:r=30:d=14"];
  const log = ffmpeg(["-benchmark", ...video, "-filter_complex", graph, "-map", "[b]", "-f", "null", "-"]);
  // Keeping the 400 frames before it would take about 1.3 GB.
  expect(Number(/maxrss=(\d+)/.exec(log)?.[1])).toBeLessThan(800_000);
}, 60_000);
