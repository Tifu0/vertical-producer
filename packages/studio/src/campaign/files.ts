import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";

const TEXT_BYTES = 512 * 1024;
const IMAGE_BYTES = 5 * 1024 ** 2;
const MAX_ENTRIES = 20_000;
const MAX_DEPTH = 8;
const SKIPPED =
  /^(\.|node_modules$|bower_components$|vendor$|dist$|build$|out$|coverage$|target$|venv$|__pycache__$)/;
/** Closed list: anything else, such as .env, keys or code, is not even opened. */
const READABLE: Record<string, number> = {
  ".md": TEXT_BYTES,
  ".html": TEXT_BYTES,
  ".css": TEXT_BYTES,
  ".scss": TEXT_BYTES,
  ".json": TEXT_BYTES,
  ".webmanifest": TEXT_BYTES,
  ".png": IMAGE_BYTES,
  ".jpg": IMAGE_BYTES,
  ".jpeg": IMAGE_BYTES,
  ".webp": IMAGE_BYTES,
};

export type RepoFiles = { paths: string[]; read: (path: string) => Buffer };

/** Readable files of an app, the shallowest first. Neither links nor hidden files are followed or listed. */
export function repoFiles(folder: string): RepoFiles {
  const paths: string[] = [];
  let level = [""];
  let seen = 0;
  for (let depth = 0; depth < MAX_DEPTH && level.length > 0; depth++) {
    const next: string[] = [];
    for (const dir of level) {
      const entries = readdirSync(join(folder, dir), { withFileTypes: true });
      for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
        if (SKIPPED.test(entry.name) || seen++ > MAX_ENTRIES) continue;
        const path = dir ? `${dir}/${entry.name}` : entry.name;
        if (entry.isDirectory()) next.push(path);
        const limit = entry.isFile() ? READABLE[extname(entry.name).toLowerCase()] : undefined;
        if (limit && statSync(join(folder, path)).size <= limit) paths.push(path);
      }
    }
    level = next;
  }
  const known = new Set(paths);
  return {
    paths,
    read: (path) => {
      if (!known.has(path)) throw new Error(`file not listed: ${path}`);
      return readFileSync(join(folder, path));
    },
  };
}
