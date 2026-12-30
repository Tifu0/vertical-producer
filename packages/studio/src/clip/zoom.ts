import { type ClipScene, HEIGHT, WIDTH } from "./layout.js";
import { positionAt, type View } from "./smooth.js";

type Zoomed = Pick<ClipScene, "in_sec" | "zooms">;

/** How much closer a zoom gets. More would show that the source has no more detail. */
const ZOOM = 1.2;
/** The face is looked for up to this far from the zoom: there may be no sample inside a short one. */
const NEARBY_SEC = 0.5;
/** Frames that a zoom takes to get close. One alone looks like a cut and more, like a camera movement. */
const RAMP = { punch: 4, hit: 2 };
const SHAKE_FRAMES = 12;
const SHAKE_PX = 26;
/** Opacity of the white in the first frames of a hit. Longer or fainter, it looks like fog over a dark picture. */
const FLASH = [0.85, 0.35];

/** Corner of the closer window that keeps the whole face, in the middle and at the height it had. */
function windowAt(from: number, to: number, view: View, shots: readonly number[], scale: number) {
  const [w, h] = [WIDTH / ZOOM, HEIGHT / ZOOM];
  const first = Math.max(from - NEARBY_SEC, ...shots.filter((s) => s <= from));
  const last = Math.min(to + NEARBY_SEC, ...shots.filter((s) => s >= to));
  const faces = view.faces
    .filter((f) => f.at >= first && f.at < last)
    .map((f) => {
      const { x, y } = positionAt(view.path, f.at);
      return { left: (f.x - x) * scale, top: (f.y - y) * scale, w: f.w * scale, h: f.h * scale };
    });
  // Without a face, the middle of the frame.
  const seen = faces.length > 0 ? faces : [{ left: WIDTH / 2, top: HEIGHT / 2, w: 0, h: 0 }];
  const left = Math.max(0, Math.min(...seen.map((f) => f.left)));
  const right = Math.min(WIDTH, Math.max(...seen.map((f) => f.left + f.w)));
  const top = Math.max(0, Math.min(...seen.map((f) => f.top)));
  const bottom = Math.min(HEIGHT, Math.max(...seen.map((f) => f.top + f.h)));
  if (right - left > w || bottom - top > h)
    throw new Error(`the zoom at ${from} would cut the face: remove it or make it shorter`);
  const still = ((top + bottom) / 2) * (1 - 1 / ZOOM);
  return {
    x: Math.round(Math.max(0, Math.min((left + right - w) / 2, WIDTH - w))),
    y: Math.round(Math.max(bottom - h, Math.min(still, top))),
  };
}

/** Moves the finished picture during the zooms. `perspective` places the window between pixels, so slow ones do not shake. */
export function zoomIn(
  scene: Zoomed,
  view: View,
  shots: readonly number[],
  scale: number,
  fps: number,
): string {
  if (scene.zooms.length === 0) return "";
  const frame = (at: number) => Math.round((at - scene.in_sec) * fps);
  const zooms = scene.zooms.map(({ from_sec, to_sec, style }) => {
    const [start, end] = [frame(from_sec), frame(to_sec) - 1];
    // From 0 to 1, how close it is. `in` counts from 1.
    const share = `min(1,(in-${start})/${style === "push" ? end - start + 1 : RAMP[style]})`;
    const window = windowAt(from_sec, to_sec, view, shots, scale);
    return { ...window, start, style, close: `between(in-1,${start},${end})*${share}` };
  });
  const hits = zooms.filter((z) => z.style === "hit");
  const corner = (axis: "x" | "y", size: number) => {
    const close = zooms.map((z) => z.close).join("+");
    const room = `(${close})*${(size * (1 - 1 / ZOOM)).toFixed(2)}`;
    const shakes = hits.map(({ start }) => {
      const passed = `(in-1-${start})`;
      const wave = `sin(${passed}*${axis === "x" ? 2.4 : 1.9}+1)`;
      return `between(${passed},0,${SHAKE_FRAMES})*${SHAKE_PX}*exp(-${passed}/4)*${wave}`;
    });
    const place = [...zooms.map((z) => `${z.close}*${z[axis]}`), ...shakes].join("+");
    // The shake cannot take the window out of the picture.
    const near = `clip(${place},0,${room})`;
    return { near, far: `${near}+${size}-${room}` };
  };
  const [x, y] = [corner("x", WIDTH), corner("y", HEIGHT)];
  const corners = [x.near, y.near, x.far, y.near, x.near, y.far, x.far, y.far];
  const names = ["x0", "y0", "x1", "y1", "x2", "y2", "x3", "y3"];
  const moved = corners.map((at, i) => `${names[i]}='${at}'`).join(":");
  const flashes = FLASH.map((opacity, i) => {
    const on = hits.map(({ start }) => `eq(n,${start + i})`).join("+");
    return `drawbox=c=white@${opacity}:t=fill:enable='${on}',`;
  });
  return `perspective=${moved}:sense=source:eval=frame,${hits.length > 0 ? flashes.join("") : ""}`;
}
