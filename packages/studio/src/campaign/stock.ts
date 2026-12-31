import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { Asset } from "../../../../scripts/license-rules.js";
import { ffmpeg } from "../ffmpeg.js";
import { safePath, workspaceDir } from "../paths.js";
import { sanitize, screen } from "../sanitize.js";

/** Photos from other people, with the same registry as assets/. */
export const STOCK = "workspace/stock/";
const API = "https://api.openverse.org/v1/images/";
/** Only these are ever contacted: the addresses of the photos come from outside. */
const HOSTS: Record<string, string> = {
  stocksnap: "cdn.stocksnap.io",
  rawpixel: "images.rawpixel.com",
  wikimedia: "upload.wikimedia.org",
  flickr: "live.staticflickr.com",
};
const CACHE_MS = 24 * 3600 * 1000;
/** The most that Openverse gives without an account. */
const PAGE = 20;
const COLUMNS = 4;
const SHOWN = 12;
/** A photo covers 1080×1920: below this it would look blurred. */
const MIN_HEIGHT = 1600;
const MAX_BYTES = 60_000_000;
const TIMEOUT_MS = 30_000;

const Photo = z.object({
  id: z.uuid(),
  title: z.string().nullable(),
  creator: z.string().nullable(),
  license: z.string(),
  source: z.string().nullable(),
  url: z.string().nullable(),
  foreign_landing_url: z.string().nullable(),
  mature: z.boolean(),
  width: z.number().nullable(),
  height: z.number().nullable(),
});
type Photo = z.infer<typeof Photo>;
type Candidate = { id: string; title: string; source: string; width: number; height: number };
type Get = typeof fetch;

const registryPath = (root: string) => join(workspaceDir(root), "stock", "licenses.json");
export const readStock = (root: string): Record<string, unknown> =>
  existsSync(registryPath(root)) ? JSON.parse(readFileSync(registryPath(root), "utf8")) : {};

async function download(get: Get, url: string): Promise<Buffer> {
  // A redirect could lead to any host.
  const response = await get(url, { redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}`);
  if (Number(response.headers.get("content-length")) > MAX_BYTES) throw new Error("the photo is too large");
  const data = Buffer.from(await response.arrayBuffer());
  if (data.length > MAX_BYTES) throw new Error("the photo is too large");
  return data;
}

/** Why a photo cannot be used, or `null`. The license is checked here and not only asked for in the search. */
function rejection({ license, mature, url, source, width, height }: Photo): string | null {
  if (license !== "cc0") return `its license is ${license}, not CC0`;
  if (mature) return "it is marked as sensitive";
  if (!url?.startsWith(`https://${HOSTS[source ?? ""]}/`)) return `${source} is not an accepted source`;
  if ((height ?? 0) < MIN_HEIGHT) return `it is ${width}×${height} and needs ${MIN_HEIGHT} px of height`;
  return null;
}

/** Someone else's text: short, without invisible characters and without orders to an agent. */
function clean(text: string | null): string {
  const line = sanitize(text ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return screen(line) ? "" : line;
}

/** Looks for CC0 photos and puts the first ones on a numbered sheet, in the same order as the list. */
export async function searchStock(
  root: string,
  query: string,
  get: Get = fetch,
): Promise<{ photos: Candidate[]; sheet: string }> {
  const key = createHash("sha256").update(query.trim().toLowerCase()).digest("hex").slice(0, 16);
  const folder = join(workspaceDir(root), "cache", "stock");
  const list = join(folder, `${key}.json`);
  const sheet = `workspace/cache/stock/${key}.jpg`;
  if (existsSync(list) && Date.now() - statSync(list).mtimeMs < CACHE_MS)
    return { photos: JSON.parse(readFileSync(list, "utf8")), sheet };

  const params = { q: query, license: "cc0", source: Object.keys(HOSTS).join(","), page_size: String(PAGE) };
  const answer = JSON.parse(String(await download(get, `${API}?${new URLSearchParams(params)}`)));
  const { results } = z.object({ results: z.array(Photo) }).parse(answer);
  const usable = results.filter((photo) => rejection(photo) === null).slice(0, SHOWN);
  if (usable.length === 0) throw new Error(`there are no usable photos for "${query}"`);

  const temporary = join(folder, randomUUID());
  mkdirSync(temporary, { recursive: true });
  try {
    const files: string[] = [];
    for (const { id } of usable) {
      const file = join(temporary, `${files.length}.img`);
      writeFileSync(file, await download(get, `${API}${id}/thumb/`));
      files.push(file);
    }
    const cells = files.map(
      (_, i) =>
        `[${i}:v]scale=360:360:force_original_aspect_ratio=decrease,pad=360:360:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p[c${i}]`,
    );
    const joined = `${files.map((_, i) => `[c${i}]`).join("")}concat=n=${files.length}`;
    const tile = `tile=${COLUMNS}x${Math.ceil(files.length / COLUMNS)}`;
    ffmpeg([
      ...["-y", ...files.flatMap((file) => ["-i", file])],
      ...["-filter_complex", `${cells.join(";")};${joined},${tile}[out]`],
      ...["-map", "[out]", "-frames:v", "1", "-q:v", "4", safePath(root, sheet)],
    ]);
  } finally {
    rmSync(temporary, { recursive: true, force: true, maxRetries: 5 });
  }
  const photos = usable.map((photo) => ({
    ...{ id: photo.id, title: clean(photo.title), source: photo.source ?? "" },
    ...{ width: photo.width ?? 0, height: photo.height ?? 0 },
  }));
  writeFileSync(list, JSON.stringify(photos));
  return { photos, sheet };
}

/** Downloads a photo and writes down its license. Encoding it again removes its metadata and anything hidden in it. */
export async function addStock(root: string, id: string, get: Get = fetch): Promise<string> {
  const photo = Photo.parse(JSON.parse(String(await download(get, `${API}${z.uuid().parse(id)}/`))));
  const problem = rejection(photo);
  if (problem || !photo.url) throw new Error(`the photo cannot be used: ${problem}`);
  const name = `stock/${photo.id}.jpg`;
  const file = safePath(root, `workspace/${name}`);
  mkdirSync(join(workspaceDir(root), "stock"), { recursive: true });
  const original = `${file}.part`;
  try {
    writeFileSync(original, await download(get, photo.url));
    ffmpeg([
      ...["-y", "-i", original, "-vf", "scale=-2:'min(2400,ih)'", "-frames:v", "1"],
      ...["-map_metadata", "-1", "-q:v", "3", file],
    ]);
  } finally {
    rmSync(original, { force: true });
  }
  const entry: Asset & { creator: string } = {
    license: "CC0-1.0",
    source: photo.foreign_landing_url ?? photo.url,
    creator: clean(photo.creator),
    sha256: createHash("sha256").update(readFileSync(file)).digest("hex"),
    added: new Date().toISOString().slice(0, 10),
  };
  writeFileSync(registryPath(root), `${JSON.stringify({ ...readStock(root), [name]: entry }, null, 2)}\n`);
  return `workspace/${name}`;
}
