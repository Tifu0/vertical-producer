import { createHash, randomUUID } from "node:crypto";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { Locale, Rights, Sha256 } from "@vs/contracts";
import { z } from "zod";
import type { Transcript, transcribe } from "../audio/transcribe.js";
import { workspaceDir } from "../paths.js";
import { moduleId } from "../python.js";
import { sanitize } from "../sanitize.js";
import { mergeChunks, planChunks } from "./chunks.js";
import type { download } from "./download.js";
import { type detectFaces, FaceSamples } from "./faces.js";
import { outline } from "./outline.js";
import { extractSpeech, findShots, probe } from "./probe.js";

export type Tools = {
  transcribe: typeof transcribe;
  detectFaces: typeof detectFaces;
  download: typeof download;
};

const Source = z.strictObject({
  trust: z.literal("untrusted"),
  sha256: Sha256,
  /** The original is read where it is: copying hours of video would fill the disk. */
  file: z.string(),
  bytes: z.number(),
  modified_ms: z.number(),
  url: z.string().nullable(),
  title: z.string(),
  rights: Rights,
  rights_note: z.string().nullable(),
  locale: Locale,
  duration_sec: z.number(),
  width: z.number(),
  height: z.number(),
  shots: z.array(z.number()),
});
export type Source = z.infer<typeof Source>;
export type IngestOptions = {
  ref: string;
  rights: Rights;
  rightsNote: string | null;
  locale: Locale;
};

const sourcesDir = (root: string) => join(workspaceDir(root), "sources");
const oneLine = (text: string) => sanitize(text).replace(/\s+/g, " ").trim();
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

/** Written under another name first: an interrupted run leaves no half file that looks complete. */
function writeJson(path: string, value: unknown): void {
  writeFileSync(`${path}.part`, JSON.stringify(value));
  renameSync(`${path}.part`, path);
}

async function cached<T>(path: string, make: () => Promise<T>): Promise<T> {
  if (!existsSync(path)) writeJson(path, await make());
  return readJson(path) as T;
}

async function hashFile(file: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
}

function storedSources(root: string): Source[] {
  if (!existsSync(sourcesDir(root))) return [];
  return readdirSync(sourcesDir(root))
    .map((name) => join(sourcesDir(root), name, "source.json"))
    .filter((path) => existsSync(path))
    .map((path) => Source.parse(readJson(path)));
}

/** Leaves the download in its final folder, named by its hash. */
async function fetchVideo(root: string, url: string, tools: Tools) {
  const known = storedSources(root).find((s) => s.url === url && existsSync(s.file));
  if (known) return { file: known.file, sha256: known.sha256, title: known.title };
  const temporary = join(sourcesDir(root), `download-${randomUUID()}`);
  mkdirSync(temporary, { recursive: true });
  try {
    const { file, title } = await tools.download(url, temporary);
    const sha256 = await hashFile(file);
    const folder = join(sourcesDir(root), sha256);
    mkdirSync(folder, { recursive: true });
    const target = join(folder, `original${extname(file)}`);
    renameSync(file, target);
    return { file: target, sha256, title };
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

async function openFile(ref: string) {
  const file = resolve(ref);
  if (!statSync(file, { throwIfNoEntry: false })?.isFile()) throw new Error(`video not found: ${file}`);
  return { file, sha256: await hashFile(file), title: basename(file, extname(file)) };
}

async function listen(root: string, folder: string, source: Source, tools: Tools) {
  const engine = `${moduleId("transcribe")}-${source.locale}`;
  return cached(join(folder, `words-${engine}.json`), async () => {
    const chunks: { start: number; end: number; words: Transcript["words"] }[] = [];
    for (const { start, end } of planChunks(source.duration_sec)) {
      const words = await cached(join(folder, `chunk-${engine}-${start}.json`), async () => {
        const wav = join(folder, "speech.wav");
        try {
          extractSpeech(source.file, start, end, wav);
          return (await tools.transcribe(root, wav, source.locale)).words;
        } finally {
          rmSync(wav, { force: true });
        }
      });
      const inVideo = words.map((w) => ({
        word: oneLine(w.word),
        start: Math.round((w.start + start) * 1000) / 1000,
        end: Math.round((w.end + start) * 1000) / 1000,
      }));
      chunks.push({ start, end, words: inVideo.filter((w) => w.word !== "") });
    }
    return mergeChunks(chunks);
  });
}

/** Everything that later steps need to know about a video, without opening it again. */
export async function ingest(root: string, options: IngestOptions, tools: Tools): Promise<Source> {
  const { ref, rights, rightsNote, locale } = options;
  if (rights !== "own" && !rightsNote) throw new Error("explain the license or permission with --note");
  const url = /^[a-z]+:\/\//i.test(ref) ? ref : null;
  const { file, sha256, title } = url ? await fetchVideo(root, url, tools) : await openFile(ref);
  const facts = probe(file);
  const folder = join(sourcesDir(root), sha256);
  mkdirSync(folder, { recursive: true });

  const { size, mtimeMs } = statSync(file);
  const source: Source = {
    ...{ trust: "untrusted", sha256, file, bytes: size, modified_ms: mtimeMs, url },
    ...{ title: oneLine(title), rights, rights_note: rightsNote, locale, ...facts },
    shots: await cached(join(folder, "shots.json"), async () => findShots(file)),
  };
  const words = await listen(root, folder, source, tools);
  await cached(join(folder, `faces-${moduleId("faces")}.json`), () => tools.detectFaces(root, file, facts));

  for (const name of readdirSync(folder).filter((n) => n.startsWith("outline-"))) rmSync(join(folder, name));
  const parts = outline(words);
  parts.forEach((lines, i) => {
    writeJson(join(folder, `outline-${i + 1}.json`), {
      ...{ trust: "untrusted", part: i + 1, parts: parts.length, lines },
    });
  });
  // Written last: its presence means that the ingest is complete.
  writeJson(join(folder, "source.json"), source);
  return source;
}

/** What `vs render` needs from an ingested video. Fails if the original is no longer the same file. */
export function openSource(root: string, sha256: string) {
  const folder = join(sourcesDir(root), Sha256.parse(sha256));
  if (!existsSync(join(folder, "source.json")))
    throw new Error(`video ${sha256.slice(0, 12)} is not ingested: use vs ingest`);
  const source = Source.parse(readJson(join(folder, "source.json")));
  const stat = statSync(source.file, { throwIfNoEntry: false });
  if (!stat) throw new Error(`video not found: ${source.file}`);
  if (stat.size !== source.bytes || stat.mtimeMs !== source.modified_ms)
    throw new Error(`${source.file} has changed since it was ingested: use vs ingest again`);
  return {
    source,
    words: readJson(
      join(folder, `words-${moduleId("transcribe")}-${source.locale}.json`),
    ) as Transcript["words"],
    faces: FaceSamples.parse(readJson(join(folder, `faces-${moduleId("faces")}.json`))),
  };
}
