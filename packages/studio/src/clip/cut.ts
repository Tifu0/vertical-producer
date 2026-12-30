import type { Transcript } from "../audio/transcribe.js";

type Words = Transcript["words"];

/** Air left around a word when suggesting a cut. */
const AIR_SEC = 0.1;
/** Whisper is not more precise than this. */
const TOLERANCE_SEC = 0.02;

const round = (value: number) => Math.round(value * 100) / 100;

/** Second between the word and its neighbour, without touching either. */
function around(words: Words, index: number): [number, number] {
  const word = words[index];
  if (!word) return [0, 0];
  const before = words[index - 1]?.end ?? 0;
  const after = words[index + 1]?.start ?? Number.POSITIVE_INFINITY;
  return [
    round(Math.max(word.start - AIR_SEC, (before + word.start) / 2)),
    round(Math.min(word.end + AIR_SEC, (word.end + after) / 2)),
  ];
}

/** The duration was approved in the manifest, so a bad cut is reported and never moved silently. */
export function cutProblems(words: Words, inSec: number, outSec: number): string[] {
  return Object.entries({ in_sec: inSec, out_sec: outSec }).flatMap(([name, at]) => {
    const index = words.findIndex((w) => at > w.start + TOLERANCE_SEC && at < w.end - TOLERANCE_SEC);
    const word = words[index];
    if (!word) return [];
    const [before, after] = around(words, index);
    return [`${name} ${at} splits "${word.word}": use ${before} or ${after}`];
  });
}

/** Words of the section, timed from its start. */
export const wordsBetween = (words: Words, inSec: number, outSec: number): Words =>
  words
    .filter((w) => (w.start + w.end) / 2 >= inSec && (w.start + w.end) / 2 < outSec)
    .map((w) => ({ word: w.word, start: round(Math.max(0, w.start - inSec)), end: round(w.end - inSec) }));
