import type { Span } from "../ingest/chunks.js";
import type { ClipScene } from "./layout.js";

/** How long the hook title stays: enough to read ten words. */
export const TITLE_SEC = 3;
/** How long a figure or an emoji stays, unless another one comes before. */
export const POPUP_SEC = 1.4;

/** What each effect sounds like. A slow zoom makes no sound. */
export const SOUND = {
  punch: { asset: "assets/sfx/whoosh.wav", gainDb: -16 },
  hit: { asset: "assets/sfx/hit.wav", gainDb: -8 },
  insert: { asset: "assets/sfx/whoosh.wav", gainDb: -13 },
  popup: { asset: "assets/sfx/pop.wav", gainDb: -12 },
};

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

/** The popups with their stretch of the finished clip. */
export function popupTimes(scene: Section & Pick<ClipScene, "popups">, fps: number) {
  const place = toClip(scene, fps);
  const total = keptSeconds(scene, fps);
  return scene.popups.map(({ at_sec, text, emoji }, i) => {
    const start = place(at_sec);
    const next = scene.popups[i + 1];
    return { text, emoji, start, end: Math.min(start + POPUP_SEC, next ? place(next.at_sec) : total, total) };
  });
}

/** The inserts with their stretch of the finished clip, in whole frames. */
export function insertTimes(scene: Section & Pick<ClipScene, "inserts">, fps: number) {
  const place = toClip(scene, fps);
  const frame = (at: number) => Math.round(place(at) * fps);
  return scene.inserts.map((insert) => ({
    insert,
    first: frame(insert.from_sec),
    frames: frame(insert.to_sec) - frame(insert.from_sec),
  }));
}

/** What is seen is also heard. */
export function editSounds(scene: Section & Pick<ClipScene, "zooms" | "inserts" | "popups">, fps: number) {
  const place = toClip(scene, fps);
  const zooms = scene.zooms.flatMap(({ from_sec, style }) =>
    style === "push" ? [] : [{ ...SOUND[style], at: place(from_sec) }],
  );
  const popups = popupTimes(scene, fps).map(({ start }) => ({ ...SOUND.popup, at: start }));
  const inserts = scene.inserts.map(({ from_sec }) => ({ ...SOUND.insert, at: place(from_sec) }));
  return [...zooms, ...inserts, ...popups];
}

/** The longest time without a visual change. The captions do not count: they always change. */
export function longestStill(
  scene: Section & Pick<ClipScene, "zooms" | "inserts" | "popups" | "hook_title">,
  shots: readonly number[],
  fps: number,
): { length: number; at: number } {
  const place = toClip(scene, fps);
  const inSource = [
    ...scene.cuts.map((c) => c.from_sec),
    ...scene.zooms.flatMap((z) => {
      // A slow zoom moves all the time.
      const seconds = z.style === "push" ? Math.floor(z.to_sec - z.from_sec) : 0;
      return [z.from_sec, ...Array.from({ length: seconds }, (_, i) => z.from_sec + i + 1), z.to_sec];
    }),
    ...scene.inserts.flatMap((s) => [s.from_sec, s.to_sec]),
    ...scene.popups.map((p) => p.at_sec),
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
