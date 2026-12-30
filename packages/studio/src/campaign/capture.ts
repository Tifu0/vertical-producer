import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CampaignBrief, CaptureFlow } from "@vs/contracts";
import type { Browser, Page } from "playwright-core";
import { safePath } from "../paths.js";
import { launchLimited, PHONE } from "./browser.js";

const THEMES = ["light", "dark"] as const;
const SETTLE_MS = 250;
const SETTLE_TRIES = 20;
/** A free server that was asleep takes about a minute to answer. */
const WAIT_MS = 90_000;

/** Photo of the screen once it stops changing. Chrome cannot take one while it opens another page. */
export async function settledShot(page: Page): Promise<Buffer> {
  let last: Buffer | undefined;
  let failure: unknown;
  for (let i = 0; i <= SETTLE_TRIES; i++) {
    if (i > 0) await page.waitForTimeout(SETTLE_MS);
    const next = await page.screenshot({ animations: "disabled", caret: "hide" }).catch((error) => {
      failure = error;
      return undefined;
    });
    if (next && last?.equals(next)) return next;
    last = next;
  }
  if (!last) throw failure;
  return last; // Something never stops, such as a video: the photo is still valid.
}

/** Centre of the element, as a percentage of the screen. */
async function centre(page: Page, target: string): Promise<string> {
  const box = await page.locator(target).boundingBox();
  if (!box) throw new Error(`${target} is not visible`);
  const percent = (value: number, total: number) =>
    Math.min(100, Math.max(0, (value / total) * 100)).toFixed(1);
  const { width, height } = PHONE.viewport;
  return `${percent(box.x + box.width / 2, width)} ${percent(box.y + box.height / 2, height)}`;
}

async function follow(
  browser: Browser,
  flow: CaptureFlow,
  origins: ReadonlySet<string>,
  theme: string,
  locale: string,
) {
  const context = await browser.newContext({
    ...PHONE,
    locale,
    colorScheme: theme === "dark" ? "dark" : "light",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  if (flow.theme_storage) {
    const { key, light, dark } = flow.theme_storage;
    await page.addInitScript(([name, value]) => localStorage.setItem(name, value), [
      key,
      theme === "dark" ? dark : light,
    ] as const);
  }
  let problem = "";
  const blocked = new Set<string>();
  context.on("page", (popup) => {
    problem ||= "opens another window";
    void popup.close().catch(() => {});
  });
  page.on("download", () => {
    problem ||= "starts a download";
  });
  page.on("requestfailed", (request) => {
    if (!request.failure()?.errorText.includes("ERR_NAME_NOT_RESOLVED")) return;
    const { origin } = new URL(request.url());
    blocked.add(origin);
    if (request.isNavigationRequest() && request.frame() === page.mainFrame())
      problem ||= `goes to ${origin}, which is not in capture_origins`;
  });
  const shot = async (step: string) => {
    const image = await settledShot(page);
    if (!problem && !origins.has(new URL(page.url()).origin)) problem = "leaves capture_origins";
    if (problem) throw new Error(`${step} ${problem}`);
    return image;
  };

  try {
    await page.goto(flow.url, { waitUntil: "load" }).catch((error: Error) => {
      throw new Error(problem ? `the first page ${problem}` : error.message);
    });
    const shots: Buffer[] = [];
    const taps: string[] = [];
    let previous = "the first page";
    for (const [i, step] of flow.steps.entries()) {
      const target = page.locator(step.target);
      if (step.action === "wait") {
        await target.waitFor({ timeout: WAIT_MS });
        continue;
      }
      // The photo is taken with the element already visible, so that the finger falls on it.
      if (step.action !== "show") await target.scrollIntoViewIfNeeded();
      shots.push(await shot(previous));
      taps.push(step.action === "show" ? "-" : await centre(page, step.target));
      if (step.action === "show") await target.scrollIntoViewIfNeeded();
      else await target.tap();
      if (step.action === "type") await target.fill(step.text);
      previous = `step ${i + 1}`;
    }
    shots.push(await shot(previous));
    return { shots, taps: taps.join(", "), blocked: [...blocked] };
  } finally {
    await context.close();
  }
}

type Capture = {
  flow_id: string;
  /** Ready to copy into an `app_mockup` scene. */
  themes: { theme: string; media_assets: string[]; taps: string }[];
  blocked_origins: string[];
  same_in_dark: boolean;
};

/** Photographs the journey in light and dark. The app only sees the origins allowed in the brief. */
export async function captureFlow(root: string, flow: CaptureFlow, brief: CampaignBrief): Promise<Capture> {
  const origins = new Set(
    brief.mode === "zero_source" ? brief.product.capture_origins.map((url) => new URL(url).origin) : [],
  );
  if (!origins.has(new URL(flow.url).origin)) throw new Error(`${flow.url} is not in capture_origins`);

  const base = "workspace/captures";
  mkdirSync(safePath(root, base), { recursive: true });
  const draft = mkdtempSync(join(safePath(root, base), "draft-"));
  try {
    const browser = await launchLimited([...origins]);
    const results = await Promise.all(
      THEMES.map((theme) => follow(browser, flow, origins, theme, brief.primary_locale)),
    ).finally(() => browser.close());
    const capture: Capture = {
      flow_id: flow.flow_id,
      themes: results.map(({ shots, taps }, i) => ({
        theme: THEMES[i] ?? "",
        media_assets: shots.map((data, n) => {
          const name = `${THEMES[i]}-${n + 1}.png`;
          writeFileSync(join(draft, name), data);
          return `${base}/${flow.flow_id}/${name}`;
        }),
        taps,
      })),
      blocked_origins: [...new Set(results.flatMap((r) => r.blocked))],
      same_in_dark: results[0]?.shots.every((data, n) => results[1]?.shots[n]?.equals(data)) ?? false,
    };
    writeFileSync(join(draft, "capture.json"), `${JSON.stringify(capture, null, 2)}\n`);
    const output = safePath(root, `${base}/${flow.flow_id}`);
    rmSync(output, { recursive: true, force: true });
    renameSync(draft, output);
    return capture;
  } finally {
    rmSync(draft, { recursive: true, force: true });
  }
}
