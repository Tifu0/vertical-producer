import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, extname, join } from "node:path";
import { ProductFacts } from "@vs/contracts";
import { type BrowserContext, chromium, type Page } from "playwright-core";
import { safePath } from "../paths.js";
import { chromePath } from "../render/hyperframes.js";
import { brandStyles, type FactCollector, factCollector, toJson } from "./facts.js";
import { type RepoFiles, repoFiles } from "./files.js";
import { visibleText } from "./visible-text.js";

const ORIGIN = "http://app.invalid";
const IMAGE = /\.(png|jpe?g|webp)$/i;
const SCREENSHOT = /screen|shot|captur|pantalla|demo|preview|hero/i;
const TYPES: Record<string, string> = { ".css": "text/css", ".png": "image/png", ".webp": "image/webp" };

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
async function images(page: Page, files: RepoFiles, label: FactCollector["label"]) {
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
      return size && Math.min(size.width, size.height) >= 300 ? [{ path, origin: label(path), ...size }] : [];
    })
    .slice(0, 8);
}

async function readRepo(context: BrowserContext, folder: string, ref: string) {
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
  let description = facts.clean(pack.description, packagePath, 400);
  description ??= facts.clean(manifest.description, manifestPath, 400);

  const readmes = files.paths.filter((path) => /^readme[^/]*\.md$/i.test(path)).slice(0, 2);
  for (const path of readmes) {
    await openStatic(page, files, path, readmePage(files.read(path).toString("utf8")));
    const { blocks, hidden } = await visibleText(page);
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
  const found = await images(page, files, facts.label);
  return {
    images: found,
    facts: (assets: string[]) =>
      facts.finish({
        name:
          facts.clean(manifest.name, manifestPath, 80) ??
          title ??
          facts.clean(pack.name, packagePath, 80) ??
          null,
        description,
        ...brandStyles(styles.join("\n")),
        images: found.map(({ origin, width, height }, i) => ({
          asset: assets[i] ?? "",
          origin,
          width,
          height,
        })),
      }),
  };
}

const slug = (text: string) =>
  text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "app";

/** Extracts the facts of an app by only reading files. Nothing of the app is installed or run. */
export async function inspectRepo(
  root: string,
  target: string,
): Promise<{ path: string; facts: ProductFacts }> {
  if (!statSync(target, { throwIfNoEntry: false })?.isDirectory())
    throw new Error(`there is no folder at ${target}`);
  const folder = realpathSync(target);
  const ref = slug(basename(folder));
  const output = `workspace/products/${ref}`;
  mkdirSync(safePath(root, "workspace/products"), { recursive: true });
  const draft = mkdtempSync(join(safePath(root, "workspace/products"), "draft-"));
  const browser = await chromium.launch({
    executablePath: await chromePath(),
    // Intercepting requests is not enough: Chrome connects ahead to the sites that the HTML mentions.
    args: ["--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND"],
    // Playwright turns it off by default, and this HTML is not ours. The Linux of CI does not allow it.
    chromiumSandbox: process.platform === "win32",
  });
  try {
    const context = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: "block" });
    const repo = await readRepo(context, folder, ref);
    const names = repo.images.map(({ path }, i) => `image-${i + 1}${extname(path).toLowerCase()}`);
    const facts = ProductFacts.parse(repo.facts(names.map((name) => `${output}/${name}`)));
    for (const [i, { path }] of repo.images.entries())
      copyFileSync(join(folder, path), join(draft, names[i] ?? ""));
    writeFileSync(join(draft, "product_facts.json"), toJson(facts));
    rmSync(safePath(root, output), { recursive: true, force: true });
    renameSync(draft, safePath(root, output));
    return { path: `${output}/product_facts.json`, facts };
  } finally {
    await browser.close();
    rmSync(draft, { recursive: true, force: true });
  }
}
