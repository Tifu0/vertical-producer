import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Span } from "../ingest/chunks.js";
import type { ProjectFile } from "../render/compile.js";
import { openProject, withPage } from "../render/page.js";

/** Safe area of specs.md §8.2 plus 40 px on each side: the outline and the descenders go past the text box. */
export const CAPTION_AREA = { x: 25, y: 229, width: 975, height: 1059 };
/**
 * Photographs the captions with transparency and returns an FFmpeg list with the time of each picture.
 * Only what moves needs one per frame. The rest of the time, the last picture stays.
 */
export async function captureCaptions(
  project: readonly ProjectFile[],
  fps: number,
  duration: number,
  folder: string,
): Promise<string> {
  mkdirSync(folder, { recursive: true });
  const total = Math.round(duration * fps);
  const entries = await withPage(async (page) => {
    await openProject(page, project);
    const moving: Span[] = await page.evaluate(
      () => (window as unknown as { SCENE: { moving: Span[] } }).SCENE.moving,
    );
    // In milliseconds. The frame after the end shows how it stays.
    const frames = moving.flatMap(({ start, end }) => {
      const first = Math.round((start / 1000) * fps);
      const last = Math.ceil((end / 1000) * fps) + 1;
      return Array.from({ length: last - first + 1 }, (_, n) => first + n);
    });
    const shown = [...new Set(frames)].filter((frame) => frame < total).sort((a, b) => a - b);
    const list: string[] = [];
    for (const [i, frame] of shown.entries()) {
      await page.evaluate(
        (ms) => {
          for (const animation of document.getAnimations()) animation.currentTime = ms;
        },
        Math.ceil((frame / fps) * 1000),
      );
      const name = `${String(frame).padStart(5, "0")}.png`;
      await page.screenshot({ path: join(folder, name), omitBackground: true, clip: CAPTION_AREA });
      list.push(`file '${name}'\nduration ${(((shown[i + 1] ?? total) - frame) / fps).toFixed(6)}\n`);
    }
    return list;
  });
  const list = join(folder, "list.txt");
  writeFileSync(list, entries.join(""));
  return list;
}
