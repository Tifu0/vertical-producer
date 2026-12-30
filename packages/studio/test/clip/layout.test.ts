import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { layoutFilter } from "../../src/clip/layout.js";
import { ffmpeg, ffmpegBytes } from "../../src/ffmpeg.js";
import type { FaceSamples } from "../../src/ingest/faces.js";

let dir: string;
let dual: string;
const W = 1080;
const RED = [255, 0, 0];
const BLUE = [0, 0, 255];

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "vs-layout-"));
  dual = join(dir, "dual.mp4");
  // Dual recording: blue screen on the left and, on the right, a red camera with a lime "face" that moves.
  const face = "color=lime:s=200x200:r=30:d=4";
  const graph = `color=blue:s=1920x1080:r=30:d=4[a];color=red:s=1920x1080:r=30:d=4[b];${face}[f];[a][b]hstack[s];[s][f]overlay=x='2000+400*t':y=400`;
  ffmpeg(["-f", "lavfi", "-i", graph, "-t", "4", "-c:v", "libx264", "-pix_fmt", "yuv420p", dual]);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const faces: FaceSamples = Array.from({ length: 8 }, (_, i) => ({
  at: i / 2,
  faces: [{ x: 2000 + 200 * i, y: 400, w: 200, h: 200, score: 0.9 }],
}));
const source = { width: 3840, height: 1080, shots: [], faces };
const SCREEN = { x: 0, y: 0, w: 1920, h: 1080 };
const CAMERA = { x: 1920, y: 0, w: 1920, h: 1080 };

type Scene = Parameters<typeof layoutFilter>[0];
/** Colour of a pixel of the finished frames at some seconds of the clip, in order. One FFmpeg run for all of them. */
function frames(scene: Scene, seconds: readonly number[]) {
  const chosen = seconds.map((at) => `eq(n,${Math.ceil(at * 30)})`).join("+");
  const filter = `${layoutFilter(scene, source, 30)};[v]select='${chosen}'[out]`;
  const input = ["-ss", String(scene.in_sec), "-i", dual, "-filter_complex", filter, "-map", "[out]"];
  const output = ["-fps_mode", "passthrough", "-frames:v", String(seconds.length), "-f", "rawvideo"];
  const raw = ffmpegBytes([...input, ...output, "-pix_fmt", "rgb24", "pipe:1"]);
  const size = W * 1920 * 3;
  expect(raw).toHaveLength(size * seconds.length);
  return seconds.map((_, i) => (x: number, y: number) => {
    const at = i * size + (y * W + x) * 3;
    return [...raw.subarray(at, at + 3)];
  });
}
const pixels = (scene: Scene, at: number) => frames(scene, [at])[0] as (x: number, y: number) => number[];
const near = (color: number[], expected: number[]) =>
  color.forEach((c, i) => {
    expect(Math.abs(c - (expected[i] ?? 0))).toBeLessThan(40);
  });
const clip = { in_sec: 0.5, out_sec: 3.5, zooms: [] };

test("face_track follows the face inside the chosen area", () => {
  for (const pixel of frames({ ...clip, layout: "face_track", crops: [CAMERA] }, [0, 1.25, 2.9])) {
    const row = Array.from({ length: W / 20 }, (_, i) => pixel(i * 20, 890));
    // The whole face is there: 200 px of the source are 355 in the frame.
    expect(row.filter(([r = 0, g = 0]) => g > 200 && r < 60).length).toBeGreaterThanOrEqual(17);
    near(pixel(540, 100), RED);
  }
});

test("split_v gives each area half of the frame", () => {
  const pixel = pixels({ ...clip, layout: "split_v", crops: [SCREEN, CAMERA] }, 1);
  near(pixel(540, 20), BLUE);
  near(pixel(540, 940), BLUE);
  near(pixel(540, 980), RED);
});

test("screen_over_cam shows the whole screen and fills the rest with the camera", () => {
  const pixel = pixels({ ...clip, layout: "screen_over_cam", crops: [SCREEN, CAMERA] }, 1);
  near(pixel(5, 5), BLUE);
  near(pixel(1075, 600), BLUE);
  near(pixel(540, 620), RED);
  near(pixel(540, 1910), RED);
});

test("blur_fit shows the whole picture over a blurred copy", () => {
  const pixel = pixels({ ...clip, layout: "blur_fit", crops: [] }, 1);
  near(pixel(5, 960), BLUE);
  near(pixel(1075, 960), RED);
  const [r = 0, , b = 0] = pixel(5, 100);
  expect(r + b).toBeGreaterThan(20);
});

test("an area outside the video is rejected", () => {
  const crops = [{ ...CAMERA, x: 2000 }];
  expect(() => layoutFilter({ ...clip, layout: "face_track", crops }, source, 30)).toThrow("3840×1080");
});

test("a zoom enlarges the face without taking it out of the frame, and only while it lasts", () => {
  const zoomed = {
    ...clip,
    layout: "face_track" as const,
    crops: [CAMERA],
    zooms: [{ from_sec: 1.5, to_sec: 2.5, style: "punch" as const }],
  };
  const lime = (at: number) => {
    const pixel = pixels(zoomed, at);
    const row = Array.from({ length: W / 20 }, (_, i) => pixel(i * 20, 890));
    const found = row.flatMap(([r = 0, g = 0], i) => (g > 200 && r < 60 ? [i * 20] : []));
    return { width: found.length * 20, from: found[0] ?? 0, to: found.at(-1) ?? 0 };
  };
  expect(lime(0.5).width).toBeLessThan(380);
  expect(lime(2.5).width).toBeLessThan(380);
  for (const at of [1.2, 1.9]) {
    const face = lime(at);
    // 355 px of face become 427.
    expect(face.width).toBeGreaterThanOrEqual(400);
    expect(face.from).toBeGreaterThan(0);
    expect(face.to).toBeLessThan(W - 20);
  }
}, 30_000);

test("a zoom in which the face does not fit is rejected", () => {
  const big = source.faces.map(({ at }) => ({
    at,
    faces: [{ x: 2500, y: 200, w: 560, h: 560, score: 0.9 }],
  }));
  const zooms = [{ from_sec: 1, to_sec: 2, style: "punch" as const }];
  const scene = { ...clip, layout: "face_track" as const, crops: [CAMERA], zooms };
  expect(() => layoutFilter(scene, { ...source, faces: big }, 30)).toThrow("zoom at 1");
});

test("a slow zoom gets closer little by little and a hit starts with a flash", () => {
  const styled = (style: "push" | "hit") => ({
    ...{ ...clip, layout: "face_track" as const, crops: [CAMERA] },
    zooms: [{ from_sec: 1.5, to_sec: 2.5, style }],
  });
  const lime = (at: number) => {
    const pixel = pixels(styled("push"), at);
    return Array.from({ length: W / 10 }, (_, i) => pixel(i * 10, 890)).filter(
      ([r = 0, g = 0]) => g > 200 && r < 60,
    ).length;
  };
  const [early, late] = [lime(1.2), lime(1.9)];
  expect(early).toBeGreaterThan(35);
  expect(late).toBeGreaterThan(early + 3);
  const [, green = 0] = pixels(styled("hit"), 1)(540, 100);
  expect(green).toBeGreaterThan(90);
  near(pixels(styled("hit"), 1.5)(540, 100), RED);
}, 30_000);
