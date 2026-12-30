import { extname } from "node:path";
import { type Browser, chromium, type Page } from "playwright-core";
import type { ProjectFile } from "./compile.js";
import { chromePath } from "./hyperframes.js";

const ORIGIN = "http://scene.invalid";
const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
};

/** The Chrome that HyperFrames renders with, so what is measured is what will be seen. */
export async function withPage<T>(job: (page: Page) => Promise<T>): Promise<T> {
  const browser: Browser = await chromium.launch({ executablePath: await chromePath() });
  try {
    return await job(await browser.newPage({ viewport: { width: 1080, height: 1920 } }));
  } finally {
    await browser.close();
  }
}

/** Opens a project with its animations stopped. It is served from memory: anything else is blocked. */
export async function openProject(page: Page, project: readonly ProjectFile[]): Promise<void> {
  const files = new Map(project.map((f) => [`/${f.name}`, f.data]));
  await page.unrouteAll();
  await page.route("**/*", (route) => {
    const { origin, pathname } = new URL(route.request().url());
    const body = origin === ORIGIN ? files.get(pathname) : undefined;
    return body ? route.fulfill({ body, contentType: CONTENT_TYPES[extname(pathname)] }) : route.abort();
  });
  await page.goto(`${ORIGIN}/index.html`);
  await page.evaluate(async () => {
    await (window as unknown as { __hf: { buildReady: { scene: Promise<void> } } }).__hf.buildReady.scene;
    for (const animation of document.getAnimations()) animation.pause();
  });
}
