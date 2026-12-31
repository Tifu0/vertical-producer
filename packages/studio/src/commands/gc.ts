import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { workspaceDir } from "../paths.js";

const CACHE_DIRS = ["scenes", "clips", "tts", "sheets", "stock"] as const;
const DEFAULT_DAYS = 14;
const DAY_MS = 24 * 3_600_000;

export function parseGc(args: readonly string[]) {
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        days: { type: "string", default: String(DEFAULT_DAYS) },
        "dry-run": { type: "boolean", default: false },
      },
    });
    const days = Number(values.days);
    if (positionals.length > 0 || !Number.isInteger(days) || days < 1) return null;
    return { days, dryRun: values["dry-run"] };
  } catch {
    return null;
  }
}

/** Deletes only stale artifacts inside workspace/cache/{scenes,clips,tts,sheets,stock}. */
export function cleanCache(
  root: string,
  { days, dryRun }: { days: number; dryRun: boolean },
): { files: number; bytes: number } {
  const cutoff = Date.now() - days * DAY_MS;
  const cache = join(workspaceDir(root), "cache");
  let files = 0;
  let bytes = 0;
  for (const name of CACHE_DIRS) {
    const dir = join(cache, name);
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const full = join(entry.parentPath, entry.name);
      const stat = statSync(full);
      if (stat.mtimeMs >= cutoff) continue;
      files++;
      bytes += stat.size;
      if (!dryRun) rmSync(full, { force: true });
    }
  }
  return { files, bytes };
}

export function gc(
  options: NonNullable<ReturnType<typeof parseGc>>,
  root: string,
  print: (line: string) => void,
): number {
  const { files, bytes } = cleanCache(root, options);
  const mb = (bytes / 1024 ** 2).toFixed(1);
  print(
    options.dryRun
      ? `would remove ${files} cache files (${mb} MB) older than ${options.days} days; nothing deleted`
      : `removed ${files} cache files (${mb} MB) older than ${options.days} days`,
  );
  return 0;
}
