import type { Span } from "../ingest/chunks.js";
import type { FaceSamples } from "../ingest/faces.js";

export type Rect = { x: number; y: number; w: number; h: number };
type Key = { at: number; x: number; y: number };
/** Window of fixed size and its position over time, in seconds of the source. */
export type View = { w: number; h: number; path: Key[]; faces: (Rect & { at: number })[] };

/** Share of the window the face may move through without the camera following it. */
const STILL = 0.25;
/** Samples on each side that are averaged: one second. */
const SMOOTH = 2;
/** Time between face samples. */
const SAMPLE_SEC = 0.5;
/** Space kept between the face and the edge, as a share of the face. */
const MARGIN = 0.15;

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const center = (r: Rect) => [r.x + r.w / 2, r.y + r.h / 2] as const;

/** The largest window with that proportion that fits in the area. */
export function largestWindow({ w, h }: Rect, ratio: number): { w: number; h: number } {
  return w / h > ratio ? { w: Math.round(h * ratio), h } : { w, h: Math.round(w / ratio) };
}

/** The same person throughout the shot: the largest face at first, and then the nearest to it. */
export function followFace(samples: FaceSamples, area: Rect): (Rect & { at: number })[] {
  const found: (Rect & { at: number })[] = [];
  for (const { at, faces } of samples) {
    const inside = faces.filter((f) => {
      const [x, y] = center(f);
      return x >= area.x && x < area.x + area.w && y >= area.y && y < area.y + area.h;
    });
    const last = found.at(-1);
    const cost = (f: Rect) => {
      if (!last) return -f.w * f.h;
      const [[x, y], [lastX, lastY]] = [center(f), center(last)];
      return Math.hypot(x - lastX, y - lastY);
    };
    const [next] = inside.sort((a, b) => cost(a) - cost(b));
    if (next) found.push({ at, x: next.x, y: next.y, w: next.w, h: next.h });
  }
  return found;
}

/** Position of the window on one axis for each face of the shot. */
function track(faces: readonly { from: number; size: number }[], window: number, low: number, high: number) {
  const centers = faces.map((f) => f.from + f.size / 2);
  const [least, most] = [Math.min(...centers), Math.max(...centers)];
  const still = most - least <= window * STILL;
  return faces.map(({ from, size }, i) => {
    const near = centers.slice(Math.max(0, i - SMOOTH), i + SMOOTH + 1);
    const target = still ? (least + most) / 2 : near.reduce((sum, c) => sum + c, 0) / near.length;
    const margin = Math.max(0, Math.min(size * MARGIN, (window - size) / 2));
    const seen = clamp(target - window / 2, from + size + margin - window, from - margin);
    return Math.round(clamp(seen, low, high - window));
  });
}

/** 9:16 window that follows the face. Each shot is tracked separately, so the camera never pans across a cut. */
export function cameraPath(
  samples: FaceSamples,
  shots: readonly number[],
  { start, end }: Span,
  area: Rect,
): View {
  const { w, h } = largestWindow(area, 9 / 16);
  // One more sample on each side, if it is the same shot: the face also moves before the first and after the last.
  const from = Math.max(start - SAMPLE_SEC, ...shots.filter((s) => s <= start));
  const to = Math.min(end + SAMPLE_SEC, ...shots.filter((s) => s >= end));
  const cuts = [from, ...shots.filter((s) => s > start && s < end), to];
  const followed: View["faces"] = [];
  const path = cuts.slice(0, -1).flatMap((from, i): Key[] => {
    const to = cuts[i + 1] ?? end;
    const faces = followFace(
      samples.filter((s) => s.at >= from && s.at < to),
      area,
    );
    followed.push(...faces);
    const [first] = faces;
    if (!first) {
      const [x, y] = center(area);
      return [{ at: from, x: Math.round(x - w / 2), y: Math.round(y - h / 2) }];
    }
    const xs = track(
      faces.map((f) => ({ from: f.x, size: f.w })),
      w,
      area.x,
      area.x + area.w,
    );
    const ys = track(
      faces.map((f) => ({ from: f.y, size: f.h })),
      h,
      area.y,
      area.y + area.h,
    );
    const keys = faces.map((f, n) => ({ at: f.at, x: xs[n] ?? 0, y: ys[n] ?? 0 }));
    const [head] = keys;
    const tail = keys.at(-1);
    // Two keys at the same instant: the window jumps with the cut instead of sliding.
    return [...(head ? [{ ...head, at: from }] : []), ...keys, ...(tail ? [{ ...tail, at: to }] : [])];
  });
  return {
    w,
    h,
    path: path.filter((k, i) => !same(path[i - 1], k) || !same(k, path[i + 1])),
    faces: followed,
  };
}

const same = (a: Key | undefined, b: Key | undefined) => a?.x === b?.x && a?.y === b?.y;

export function positionAt(path: readonly Key[], at: number): { x: number; y: number } {
  const next = path.findIndex((k) => k.at > at);
  const before = path.at(next === -1 ? -1 : Math.max(0, next - 1));
  const after = next === -1 ? before : path[next];
  if (!before || !after) throw new Error("the camera path is empty");
  const share = after.at === before.at ? 0 : clamp((at - before.at) / (after.at - before.at), 0, 1);
  return { x: before.x + (after.x - before.x) * share, y: before.y + (after.y - before.y) * share };
}
