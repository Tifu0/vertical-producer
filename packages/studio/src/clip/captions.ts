import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ProjectFile } from "../render/compile.js";
import { openProject, withPage } from "../render/page.js";

/** Safe area of specs.md §8.2 plus 40 px on each side: the outline and the descenders go past the text box. */
export const CAPTION_AREA = { x: 25, y: 229, width: 975, height: 1059 };
/** The entrance lasts 180 ms (compositions/shared/scene.js); after that the text does not move. */
const ENTRANCE_MS = 180;

/**
 * Photographs the captions with transparency and returns an FFmpeg list with the time of each picture.
 * Only the entrance needs one per frame, so it takes seconds; rendering the video in the browser, minutes.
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
    const starts: number[] = await page.evaluate(() =>
      (window as unknown as { SCENE: { chunks: { start: number }[] } }).SCENE.chunks.map((c) => c.start),
    );
    const moving = Math.ceil((ENTRANCE_MS / 1000) * fps) + 1;
    const firsts = starts.map((ms) => Math.round((ms / 1000) * fps));
    const shown = firsts.flatMap((first, i) => {
      const next = Math.min(firsts[i + 1] ?? total, total);
      return Array.from({ length: Math.max(0, Math.min(moving, next - first)) }, (_, n) => first + n);
    });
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
