import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { openSource } from "../ingest/index.js";
import { safePath } from "../paths.js";
import { SHEET_FRAMES, sheetAround } from "../qa/sheet.js";

const STEP_SEC = 0.25;

/** `null` if the arguments are not valid. */
export function parseSheet(args: readonly string[]) {
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { at: { type: "string" } },
    });
    const [sha256] = positionals;
    const at = Number(values.at || Number.NaN);
    return sha256 && positionals.length === 1 && at >= 0 && at < Number.POSITIVE_INFINITY
      ? { sha256, at }
      : null;
  } catch {
    return null;
  }
}

/** Frames around one second of an ingested video, to decide a cut without watching it. */
export async function sheet(
  { sha256, at }: NonNullable<ReturnType<typeof parseSheet>>,
  root: string,
  print: (line: string) => void,
): Promise<number> {
  const { source } = openSource(root, sha256);
  if (at > source.duration_sec) throw new Error(`the video lasts ${source.duration_sec} s`);
  const span = SHEET_FRAMES * STEP_SEC;
  const start = Math.max(0, Math.min(at - span / 2, source.duration_sec - span));
  const output = `workspace/cache/sheets/${sha256.slice(0, 12)}-${at}.png`;
  mkdirSync(dirname(safePath(root, output)), { recursive: true });
  sheetAround(source.file, start, STEP_SEC, safePath(root, output));
  print(output);
  print(`${SHEET_FRAMES} frames by rows, from ${start.toFixed(2)} s, one every ${STEP_SEC} s`);
  return 0;
}
