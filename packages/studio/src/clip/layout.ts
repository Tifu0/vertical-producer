import type { VariantManifest } from "@vs/contracts";
import type { FaceSamples } from "../ingest/faces.js";
import { cameraPath, followFace, largestWindow, type Rect, type View } from "./smooth.js";
import { zoomIn } from "./zoom.js";

export type ClipScene = Extract<VariantManifest["scenes"][number], { renderer: "clip" }>;
type Section = Pick<ClipScene, "in_sec" | "out_sec" | "layout" | "crops" | "zooms">;
export type Picture = { width: number; height: number; shots: readonly number[]; faces: FaceSamples };

export const WIDTH = 1080;
export const HEIGHT = 1920;
/** With a taller screen the camera would be left without room. */
const MAX_SCREEN_HEIGHT = 960;

const even = (value: number) => Math.round(value / 2) * 2;
const crop = ({ x, y, w, h }: Rect) => `crop=${w}:${h}:${x}:${y}`;

const screenHeight = ({ w, h }: Pick<Rect, "w" | "h">) => even((WIDTH * h) / w);

/** Where the captions end if they go over the seam of the two areas, half on each. */
const OVER_SEAM = 100;
const SAFE_BOTTOM = 1248;

/** Pixels the captions go up from the bottom of the safe area. */
export function captionLift({ layout, crops: [first] }: Pick<ClipScene, "layout" | "crops">): number {
  if (layout === "split_v") return SAFE_BOTTOM - HEIGHT / 2 - OVER_SEAM;
  if (layout === "screen_over_cam" && first) return SAFE_BOTTOM - screenHeight(first) - OVER_SEAM;
  return 0;
}

/** Position over time as an FFmpeg expression. Halving keeps the nesting short: FFmpeg limits its depth. */
function overTime(path: View["path"], axis: "x" | "y", start: number, scale: number): string {
  const at = (i: number) => ((path[i]?.at ?? 0) - start).toFixed(3);
  const value = (i: number) => (path[i]?.[axis] ?? 0) * scale;
  const between = (from: number, to: number): string => {
    if (from === to) return value(from).toFixed(2);
    if (to - from > 1) {
      const middle = Math.floor((from + to) / 2);
      return `if(lt(t,${at(middle)}),${between(from, middle)},${between(middle, to)})`;
    }
    const length = Number(at(to)) - Number(at(from));
    if (value(from) === value(to) || length <= 0) return value(from).toFixed(2);
    const slope = (value(to) - value(from)) / length;
    return `${value(from).toFixed(2)}+(t-${at(from)})*${slope.toFixed(4)}`;
  };
  return between(0, path.length - 1);
}

/** Fixed window that fills its space, centred on the usual position of the face if there is one. */
function fill(area: Rect, width: number, height: number, faces: FaceSamples): string {
  const window = largestWindow(area, width / height);
  const seen = followFace(faces, area);
  const middle = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const x = middle(seen.map((f) => f.x + f.w / 2)) ?? area.x + area.w / 2;
  const y = middle(seen.map((f) => f.y + f.h / 2)) ?? area.y + area.h / 2;
  const inside = (value: number, low: number, high: number) =>
    Math.round(Math.max(low, Math.min(high, value)));
  const placed = {
    ...window,
    x: inside(x - window.w / 2, area.x, area.x + area.w - window.w),
    y: inside(y - window.h / 2, area.y, area.y + area.h - window.h),
  };
  return `${crop(placed)},scale=${width}:${height}`;
}

/** Graph that turns the section, read from `in_sec`, into 1080×1920 at [v]. */
export function layoutFilter(scene: Section, source: Picture, fps: number): string {
  const { layout, crops, in_sec: start, out_sec: end } = scene;
  for (const { x, y, w, h } of crops)
    if (x + w > source.width || y + h > source.height)
      throw new Error(
        `the area ${w}×${h}+${x}+${y} leaves the video, which is ${source.width}×${source.height}`,
      );
  const whole = { x: 0, y: 0, w: source.width, h: source.height };
  const [first = whole, second = whole] = crops;
  const faces = source.faces.filter((s) => s.at >= start && s.at < end);
  // Every frame has to be at its second even if the section starts between two frames: zooms and cuts count frames.
  // Without 4:2:0 the crop can move one pixel at a time instead of two, so slow pans do not shake.
  const head = `[0:v:0]fps=${fps}:start_time=0,format=yuv444p`;
  const tail = "setsar=1,format=yuv420p[v]";
  const stack = (top: string, bottom: string) =>
    `${head},split[a][b];[a]${top}[top];[b]${bottom}[bottom];[top][bottom]vstack,${tail}`;

  switch (layout) {
    case "face_track": {
      const view = cameraPath(source.faces, source.shots, { start, end }, first);
      const scale = Math.max(WIDTH / view.w, HEIGHT / view.h);
      // The area is enlarged before moving the window: the steps are then of one pixel of the final frame.
      const local = view.path.map((k) => ({ ...k, x: k.x - first.x, y: k.y - first.y }));
      const size = `${Math.max(WIDTH, Math.ceil(first.w * scale))}:${Math.max(HEIGHT, Math.ceil(first.h * scale))}`;
      const [x, y] = (["x", "y"] as const).map((axis) => overTime(local, axis, start, scale));
      const zoom = zoomIn(scene, view, source.shots, scale, fps);
      return `${head},${crop(first)},scale=${size},crop=${WIDTH}:${HEIGHT}:x='${x}':y='${y}',${zoom}${tail}`;
    }
    case "split_v":
      return stack(fill(first, WIDTH, HEIGHT / 2, faces), fill(second, WIDTH, HEIGHT / 2, faces));
    case "screen_over_cam": {
      const height = screenHeight(first);
      if (height > MAX_SCREEN_HEIGHT)
        throw new Error("the screen area is too tall for screen_over_cam: use split_v or a wider area");
      return stack(`${crop(first)},scale=${WIDTH}:${height}`, fill(second, WIDTH, HEIGHT - height, faces));
    }
    case "blur_fit": {
      const back = `${fill(first, WIDTH, HEIGHT, [])},boxblur=40:2,eq=brightness=-0.15`;
      const front = `${crop(first)},scale=${WIDTH}:${HEIGHT}:force_original_aspect_ratio=decrease:force_divisible_by=2`;
      return `${head},split[a][b];[a]${back}[back];[b]${front}[front];[back][front]overlay=(W-w)/2:(H-h)/2,${tail}`;
    }
  }
}
