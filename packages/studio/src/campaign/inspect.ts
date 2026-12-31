import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { ProductFacts } from "@vs/contracts";
import type { BrowserContext, Page } from "playwright-core";
import { safePath } from "../paths.js";
import { launchLimited, PHONE } from "./browser.js";
import { settledShot } from "./capture.js";
import { brandStyles, type FactCollector, factCollector, toJson } from "./facts.js";
import { type RepoFiles, repoFiles } from "./files.js";
import { visibleText } from "./visible-text.js";

const ORIGIN = "http://app.invalid";
const IMAGE = /\.(png|jpe?g|webp)$/i;
const SCREENSHOT = /screen|shot|captur|pantalla|demo|preview|hero/i;
const TYPES: Record<string, string> = { ".css": "text/css", ".png": "image/png", ".webp": "image/webp" };

type Picture = { data: Buffer; type: string; origin: string; width: number; height: number };
type Found = { pictures: Picture[]; finish: (assets: string[]) => ProductFacts };

const found = (
  facts: FactCollector,
  pictures: Picture[],
  rest: Pick<ProductFacts, "name" | "description" | "colors" | "fonts">,
): Found => ({
  pictures,
  finish: (assets) =>
    facts.finish({
      ...rest,
      images: pictures.map(({ origin, width, height }, i) => ({
        asset: assets[i] ?? "",
        origin,
        width,
        height,
      })),
    }),
});

const urlPath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

/** Opens a document of the app as a drawing: no scripts, no network and only its own files. */
async function openStatic(page: Page, files: RepoFiles, path: string, html: string): Promise<void> {
  let served = false;
  await page.unrouteAll();
  await page.route("**/*", (route) => {
    const request = route.request();
    if (request.isNavigationRequest()) {
      // Only once: a <meta refresh> or a frame gets 204, which leaves the page where it is.
      if (served) return route.fulfill({ status: 204 });
      served = true;
      return route.fulfill({ body: html, contentType: "text/html; charset=utf-8" });
    }
    const { origin, pathname } = new URL(request.url());
    if (origin !== ORIGIN) return route.abort();
    const asset = files.paths.find((file) => `/${urlPath(file)}` === pathname) ?? "";
    const type = TYPES[extname(asset).toLowerCase()] ?? "image/jpeg";
    const allowed = /\.(css|png|jpe?g|webp)$/i.test(asset);
    return allowed ? route.fulfill({ body: files.read(asset), contentType: type }) : route.abort();
  });
  const folder = urlPath(path.split("/").slice(0, -1).join("/"));
  await page.goto(`${ORIGIN}/${folder ? `${folder}/` : ""}`, { waitUntil: "load" });
  // Without its build, the utility classes that hide text have no rules. addStyleTag never ends without scripts.
  await page.evaluate(() => {
    const style = document.createElement("style");
    style.textContent = ".hidden, .sr-only, .visually-hidden { display: none }";
    document.head.append(style);
  });
}

/** Markdown as preformatted HTML: comments and hidden elements then disappear as they would on GitHub. */
const readmePage = (markdown: string) =>
  `<!doctype html><body><div style="white-space: pre-wrap">${markdown
    .replace(/^(```|~~~)[\s\S]*?^\1.*$/gm, "\n")
    .replace(/^ {0,3}\[[^\]\n]{1,200}\]:.*$/gm, "")
    .replace(/!\[[^\]\n]{0,300}\]\([^)\n]{0,1000}\)/g, "")
    .replace(/\[([^\]\n]{0,300})\]\([^)\n]{0,1000}\)/g, "$1")}</div>`;

/** Paragraphs, headings and list items, without their Markdown marks. */
const paragraphs = (text: string) =>
  text
    .split(/\n\s*\n|\n(?=\s*(?:[-*+>|#]|\d+\.)\s*)/)
    .map((part) => part.replace(/^[\s#>*+|-]+/, "").replace(/\*\*|__|`|\s*\|\s*/g, " "));

function readJson(files: RepoFiles, path: string | undefined): Record<string, unknown> {
  try {
    const value: unknown = path ? JSON.parse(files.read(path).toString("utf8")) : null;
    return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  } catch {
    return {}; // A broken file of the app is not our error: that fact is simply missing.
  }
}

/** Images large enough to appear in a video, with their real size. */
async function images(page: Page, files: RepoFiles, label: FactCollector["label"]): Promise<Picture[]> {
  const candidates = files.paths
    .filter((path) => IMAGE.test(path))
    .sort((a, b) => Number(SCREENSHOT.test(b)) - Number(SCREENSHOT.test(a)))
    .slice(0, 24);
  const tags = candidates.map((path) => `<img src="/${urlPath(path)}">`);
  await openStatic(page, files, "", tags.join(""));
  const sizes = await page.evaluate(() =>
    [...document.images].map((img) => ({ width: img.naturalWidth, height: img.naturalHeight })),
  );
  return candidates
    .flatMap((path, i) => {
      const size = sizes[i];
      return size && Math.min(size.width, size.height) >= 300
        ? [{ data: files.read(path), type: extname(path).toLowerCase(), origin: label(path), ...size }]
        : [];
    })
    .slice(0, 8);
}

async function readRepo(context: BrowserContext, folder: string, ref: string): Promise<Found> {
  const files = repoFiles(folder);
  const facts = factCollector({ kind: "repo", ref });
  const find = (pattern: RegExp) => files.paths.find((path) => pattern.test(path));
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);

  const packagePath = find(/^package\.json$/) ?? "";
  const manifestPath = find(/(^|\/)(manifest\.json|[^/]+\.webmanifest)$/) ?? "";
  const pack = readJson(files, packagePath);
  const manifest = readJson(files, manifestPath);
  let title: string | null = null;
  let readmeName: string | null = null;
  let description = facts.clean(pack.description, packagePath, 400);
  description ??= facts.clean(manifest.description, manifestPath, 400);

  const readmes = files.paths.filter((path) => /^readme[^/]*\.md$/i.test(path)).slice(0, 2);
  for (const path of readmes) {
    await openStatic(page, files, path, readmePage(files.read(path).toString("utf8")));
    const { blocks, hidden } = await visibleText(page);
    readmeName ??= facts.clean(/^\s*# (.+)$/m.exec(blocks.join("\n"))?.[1], path, 80);
    for (const block of blocks.flatMap(paragraphs)) facts.text(block, path);
    facts.hidden(path, hidden);
  }
  const pages = files.paths.filter((path) => /\.html$/i.test(path)).slice(0, 6);
  const styles = files.paths
    .filter((path) => /\.s?css$/i.test(path))
    .slice(0, 40)
    .map((path) => files.read(path).toString("utf8"));
  for (const path of pages) {
    const html = files.read(path).toString("utf8");
    styles.push(html);
    await openStatic(page, files, path, html);
    const seen = await visibleText(page);
    // Deeper pages tend to be examples or tests, with titles that are not the app's.
    if (/^([^/]+\/)?index\.html$/i.test(path)) {
      title ??= facts.clean(seen.title, path, 80);
      description ??= facts.clean(seen.description, path, 400);
    }
    for (const block of seen.blocks) facts.text(block, path);
    facts.hidden(path, seen.hidden);
  }
  const pictures = await images(page, files, facts.label);
  return found(facts, pictures, {
    name:
      facts.clean(manifest.name, manifestPath, 80) ??
      title ??
      readmeName ??
      facts.clean(pack.name, packagePath, 80),
    description,
    ...brandStyles(styles.join("\n")),
  });
}

/** What the running app shows when it opens. It may only talk to its own origin. */
async function readUrl(url: URL, ref: string): Promise<Found> {
  const browser = await launchLimited([url.origin]);
  try {
    const page = await (await browser.newContext({ ...PHONE, locale: "es" })).newPage();
    const sheets: Promise<string>[] = [];
    page.on("response", (response) => {
      if (response.request().resourceType() === "stylesheet") sheets.push(response.text().catch(() => ""));
    });
    await page.goto(url.href, { waitUntil: "load", timeout: 20_000 });
    // An app can load its data after opening. One that never stops asking for more is read as it is.
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    const data = await settledShot(page);
    if (new URL(page.url()).origin !== url.origin)
      throw new Error(`${url.origin} redirects to another origin`);
    const seen = await visibleText(page);
    const inline = await page.evaluate(() =>
      [...document.styleSheets].flatMap((sheet) =>
        sheet.ownerNode instanceof HTMLStyleElement ? [sheet.ownerNode.textContent ?? ""] : [],
      ),
    );
    const facts = factCollector({ kind: "url", ref });
    for (const block of seen.blocks) facts.text(block, url.origin);
    facts.hidden(url.origin, seen.hidden);
    const { width, height } = PHONE.viewport;
    const scale = PHONE.deviceScaleFactor;
    const picture = { data, type: ".png", origin: url.origin, width: width * scale, height: height * scale };
    return found(facts, [picture], {
      name: facts.clean(seen.title, url.origin, 80),
      description: facts.clean(seen.description, url.origin, 400),
      ...brandStyles([...(await Promise.all(sheets)), ...inline].join("\n")),
    });
  } finally {
    await browser.close();
  }
}

const slug = (text: string) =>
  text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "app";

async function readFolder(target: string): Promise<{ ref: string; result: Found }> {
  if (!statSync(target, { throwIfNoEntry: false })?.isDirectory())
    throw new Error(`there is no folder at ${target}`);
  const folder = realpathSync(target);
  const ref = slug(basename(folder));
  const browser = await launchLimited([]);
  try {
    const context = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: "block" });
    return { ref, result: await readRepo(context, folder, ref) };
  } finally {
    await browser.close();
  }
}

/**
 * Extracts the facts of an app from its folder, only reading files, or from its URL, opening it in an empty browser.
 * In neither case is anything of the app installed or run on this PC.
 */
export async function inspectApp(
  root: string,
  target: string,
): Promise<{ path: string; facts: ProductFacts }> {
  const url = /^https?:\/\//i.test(target) ? new URL(target) : null;
  const { ref, result } = url
    ? { ref: slug(url.host), result: await readUrl(url, slug(url.host)) }
    : await readFolder(target);
  const output = `workspace/products/${ref}`;
  const names = result.pictures.map(({ type }, i) => `image-${i + 1}${type}`);
  const facts = ProductFacts.parse(result.finish(names.map((name) => `${output}/${name}`)));

  mkdirSync(safePath(root, "workspace/products"), { recursive: true });
  const draft = mkdtempSync(join(safePath(root, "workspace/products"), "draft-"));
  try {
    for (const [i, { data }] of result.pictures.entries()) writeFileSync(join(draft, names[i] ?? ""), data);
    writeFileSync(join(draft, "product_facts.json"), toJson(facts));
    rmSync(safePath(root, output), { recursive: true, force: true });
    renameSync(draft, safePath(root, output));
  } finally {
    rmSync(draft, { recursive: true, force: true });
  }
  return { path: `${output}/product_facts.json`, facts };
}
