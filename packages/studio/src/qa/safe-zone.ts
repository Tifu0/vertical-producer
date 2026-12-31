import type { VariantManifest } from "@vs/contracts";
import type { Page } from "playwright-core";
import type { Transcript } from "../audio/transcribe.js";
import { compileCaptions, compileScene } from "../render/compile.js";
import { openProject, withPage } from "../render/page.js";
import { type Check, check } from "./check.js";

const STEP_SEC = 0.25;
const TOLERANCE_PX = 1;

type Limits = { left: number; top: number; right: number; bottom: number };

/** First moment when something visible and marked with `data-safe` leaves the area. */
async function firstOverflow(page: Page, duration: number, limits: Limits) {
  return page.evaluate(
    async ({ duration, step, max }) => {
      const animations = document.getAnimations();
      for (let at = 0; at < duration; at += step) {
        for (const animation of animations) animation.currentTime = at * 1000;
        for (const element of document.querySelectorAll<HTMLElement>("[data-safe]")) {
          if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
          const box = element.getBoundingClientRect();
          // Text can overflow its box sideways without the box growing.
          const range = document.createRange();
          range.selectNodeContents(element);
          const text = range.getBoundingClientRect();
          const outside =
            Math.min(box.left, text.left) < max.left ||
            Math.max(box.right, text.right) > max.right ||
            box.top < max.top ||
            box.bottom > max.bottom;
          if (outside) return { at, text: (element.textContent ?? "").slice(0, 60) };
        }
      }
      return null;
    },
    { duration, step: STEP_SEC, max: limits },
  );
}

export async function safeZoneCheck(
  root: string,
  manifest: VariantManifest,
  sceneWords?: Readonly<Record<string, Transcript["words"]>>,
): Promise<Check> {
  const { width, height, fps, safe_zone: margin } = manifest.canvas;
  const limits = {
    left: margin.left_px - TOLERANCE_PX,
    top: margin.top_px - TOLERANCE_PX,
    right: width - margin.right_px + TOLERANCE_PX,
    bottom: height - margin.bottom_px + TOLERANCE_PX,
  };
  const expected = "every data-safe element inside the safe area";
  return withPage(async (page) => {
    let start = 0;
    for (const scene of manifest.scenes) {
      const words = sceneWords?.[scene.id] ?? [];
      const project =
        scene.renderer === "clip"
          ? compileCaptions(root, scene, words, fps)
          : compileScene(root, scene, fps, words, manifest.story);
      await openProject(page, project);
      const found = await firstOverflow(page, scene.duration_sec, limits);
      if (found) {
        const measured = `${scene.id}: "${found.text}"`;
        return check("safe_zone", false, { measured, expected, at: start + found.at });
      }
      start += scene.duration_sec;
    }
    return check("safe_zone", true, { measured: true, expected });
  });
}
