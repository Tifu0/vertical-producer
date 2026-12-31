import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { openSource } from "../ingest/index.js";
import { safePath } from "../paths.js";
import { SHEET_FRAMES, sheetAround } from "../qa/sheet.js";
import { parseSection } from "./pauses.js";

const STEP_SEC = 0.25;

/** With `--at`, the frames around one second; with `--in` and `--out`, a whole section. `null` if not valid. */
export function parseSheet(args: readonly string[]) {
  const section = parseSection(args);
  if (section) return section;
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

/** Twelve frames of an ingested video, to decide a cut or a framing without watching it. */
export async function sheet(
  options: NonNullable<ReturnType<typeof parseSheet>>,
  root: string,
  print: (line: string) => void,
): Promise<number> {
  const { sha256 } = options;
  const { duration_sec, file } = openSource(root, sha256).source;
  const around = "at" in options;
  if ((around ? options.at : options.end) > duration_sec)
    throw new Error(`the video lasts ${duration_sec} s`);
  const span = around ? SHEET_FRAMES * STEP_SEC : options.end - options.start;
  const start = around ? Math.max(0, Math.min(options.at - span / 2, duration_sec - span)) : options.start;
  const name = around ? options.at : `${options.start}-${options.end}`;
  const output = `workspace/cache/sheets/${sha256.slice(0, 12)}-${name}.png`;
  mkdirSync(dirname(safePath(root, output)), { recursive: true });
  const step = span / SHEET_FRAMES;
  sheetAround(file, start, step, safePath(root, output));
  print(output);
  print(`${SHEET_FRAMES} frames by rows, from ${start.toFixed(2)} s, one every ${step.toFixed(2)} s`);
  return 0;
}
