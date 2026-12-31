import { parseArgs } from "node:util";
import { pauses, wordTimes } from "../clip/cut.js";
import { openSource } from "../ingest/index.js";

/** The section that `vs pauses` and `vs words` ask for, or `null` if the arguments are not valid. */
export function parseSection(args: readonly string[]) {
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { in: { type: "string" }, out: { type: "string" } },
    });
    const [sha256] = positionals;
    const [start, end] = [Number(values.in || Number.NaN), Number(values.out || Number.NaN)];
    return sha256 && positionals.length === 1 && start >= 0 && end > start ? { sha256, start, end } : null;
  } catch {
    return null;
  }
}

/** Second at which each word starts, in as few characters as possible: an agent reads it. */
export async function listWords(
  { sha256, start, end }: NonNullable<ReturnType<typeof parseSection>>,
  root: string,
  print: (line: string) => void,
): Promise<number> {
  const { words } = openSource(root, sha256);
  print(JSON.stringify({ trust: "untrusted", words: wordTimes(words, { start, end }) }));
  return 0;
}

/** The pauses of a section, written as the fields of its scene. */
export async function listPauses(
  { sha256, start, end }: NonNullable<ReturnType<typeof parseSection>>,
  root: string,
  print: (line: string) => void,
): Promise<number> {
  const { words, voice } = openSource(root, sha256);
  const cuts = pauses(words, voice, { start, end });
  const removed = cuts.reduce((sum, c) => sum + c.to_sec - c.from_sec, 0);
  print(JSON.stringify({ duration_sec: Math.round((end - start - removed) * 100) / 100, cuts }));
  return 0;
}
