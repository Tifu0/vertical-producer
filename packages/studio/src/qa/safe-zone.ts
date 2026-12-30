import { extname } from "node:path";
import type { VariantManifest } from "@vs/contracts";
import { chromium, type Page } from "playwright-core";
import { compileScene, type HyperframesScene } from "../render/compile.js";
import { chromePath } from "../render/hyperframes.js";
import { type Check, check } from "./check.js";

const STEP_SEC = 0.25;
const TOLERANCE_PX = 1;
const ORIGIN = "http://scene.invalid";
const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
};

type Limits = { left: number; top: number; right: number; bottom: number };

/** First moment when something visible and marked with `data-safe` leaves the area. */
async function firstOverflow(page: Page, root: string, scene: HyperframesScene, fps: number, limits: Limits) {
  const files = new Map(compileScene(root, scene, fps).map((f) => [`/${f.name}`, f.data]));
  // Everything is served from memory: whatever is not part of the project is blocked.
  await page.route("**/*", (route) => {
    const { origin, pathname } = new URL(route.request().url());
    const body = origin === ORIGIN ? files.get(pathname) : undefined;
    return body ? route.fulfill({ body, contentType: CONTENT_TYPES[extname(pathname)] }) : route.abort();
  });
  await page.goto(`${ORIGIN}/index.html`);
  const found = await page.evaluate(
    async ({ duration, step, max }) => {
      await (window as unknown as { __hf: { buildReady: { scene: Promise<void> } } }).__hf.buildReady.scene;
      const animations = document.getAnimations();
      for (const animation of animations) animation.pause();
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
    { duration: scene.duration_sec, step: STEP_SEC, max: limits },
  );
  await page.unroute("**/*");
  return found;
}

export async function safeZoneCheck(root: string, manifest: VariantManifest): Promise<Check> {
  const { width, height, fps, safe_zone: margin } = manifest.canvas;
  const limits = {
    left: margin.left_px - TOLERANCE_PX,
    top: margin.top_px - TOLERANCE_PX,
    right: width - margin.right_px + TOLERANCE_PX,
    bottom: height - margin.bottom_px + TOLERANCE_PX,
  };
  const expected = "every data-safe element inside the safe area";
  const browser = await chromium.launch({ executablePath: await chromePath() });
  try {
    const page = await browser.newPage({ viewport: { width, height } });
    let start = 0;
    for (const scene of manifest.scenes) {
      if (scene.renderer === "hyperframes") {
        const found = await firstOverflow(page, root, scene, fps, limits);
        if (found)
          return check("safe_zone", false, {
            measured: `${scene.id}: "${found.text}"`,
            expected,
            at: start + found.at,
          });
      }
      start += scene.duration_sec;
    }
    return check("safe_zone", true, { measured: true, expected });
  } finally {
    await browser.close();
  }
}
