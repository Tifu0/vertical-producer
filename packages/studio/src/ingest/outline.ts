import type { Transcript } from "../audio/transcribe.js";

type Line = { start: number; end: number; text: string };

const PAUSE_SEC = 0.8;
const MAX_WORDS = 30;
/** Limit of external text that an agent reads at once (SECURITY_AND_COMPLIANCE.md §3.1), minus the heading of the file. */
const PART_BYTES = 39_900;

function toLines(words: Transcript["words"]): Line[] {
  const lines: Line[] = [];
  let count = 0;
  for (const { word, start, end } of words) {
    const line = lines.at(-1);
    if (line && count < MAX_WORDS && !/[.?!…]$/.test(line.text) && start - line.end < PAUSE_SEC) {
      line.text += ` ${word}`;
      line.end = end;
      count++;
    } else {
      lines.push({ start, end, text: word });
      count = 1;
    }
  }
  return lines;
}

/** The transcript as sentences with their time, split into parts: a word-by-word one costs ten times more to read. */
export function outline(words: Transcript["words"]): Line[][] {
  const parts: Line[][] = [[]];
  let size = 2;
  for (const line of toLines(words)) {
    const bytes = Buffer.byteLength(JSON.stringify(line)) + 1;
    if (size + bytes > PART_BYTES) {
      parts.push([]);
      size = 2;
    }
    parts.at(-1)?.push(line);
    size += bytes;
  }
  return parts;
}
