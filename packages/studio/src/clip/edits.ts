import type { Span } from "../ingest/chunks.js";
import type { ClipScene } from "./layout.js";

/** How long the hook title stays: enough to read ten words. */
export const TITLE_SEC = 3;

export type Section = Pick<ClipScene, "in_sec" | "out_sec" | "cuts">;

/** Stretches that stay, in seconds from `in_sec` and in whole frames, so picture, sound and captions agree. */
export function kept({ in_sec, out_sec, cuts }: Section, fps: number): Span[] {
  const frame = (at: number) => Math.round((at - in_sec) * fps) / fps;
  const edges = [0, ...cuts.flatMap((c) => [frame(c.from_sec), frame(c.to_sec)]), frame(out_sec)];
  return edges
    .flatMap((start, i) => (i % 2 === 0 ? [{ start, end: edges[i + 1] ?? start }] : []))
    .filter(({ start, end }) => end > start);
}

export const keptSeconds = (section: Section, fps: number): number =>
  kept(section, fps).reduce((sum, { start, end }) => sum + end - start, 0);

/** Second of the finished clip in which a second of the source is seen. Inside a cut, the second of the cut. */
export function toClip(section: Section, fps: number): (at: number) => number {
  const stretches = kept(section, fps);
  return (at) =>
    stretches.reduce(
      (sum, { start, end }) => sum + Math.max(0, Math.min(at - section.in_sec, end) - start),
      0,
    );
}

/** The longest time without a visual change. The captions do not count: they always change. */
export function longestStill(
  scene: Section & Pick<ClipScene, "zooms" | "hook_title">,
  shots: readonly number[],
  fps: number,
): { length: number; at: number } {
  const place = toClip(scene, fps);
  const inSource = [
    ...scene.cuts.map((c) => c.from_sec),
    ...scene.zooms.flatMap((z) => [z.from_sec, z.to_sec]),
    ...shots.filter((s) => s > scene.in_sec && s < scene.out_sec),
  ];
  const total = keptSeconds(scene, fps);
  const changes = [0, ...inSource.map(place), ...(scene.hook_title ? [TITLE_SEC] : []), total]
    .filter((at) => at <= total)
    .sort((a, b) => a - b);
  let longest = { length: 0, at: 0 };
  changes.forEach((at, i) => {
    const length = Math.round(((changes[i + 1] ?? at) - at) * 100) / 100;
    if (length > longest.length) longest = { length, at };
  });
  return longest;
}
