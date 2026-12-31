import type { Transcript } from "../audio/transcribe.js";
import type { Span } from "../ingest/chunks.js";
import { type Section, toClip } from "./edits.js";

type Words = Transcript["words"];

/** Air left around a word when suggesting a cut. */
const AIR_SEC = 0.1;
/** Air left on each side of a removed pause. The voice detector already leaves some more. */
const PAUSE_AIR_SEC = 0.05;
/** A pause is only removed if at least this much goes: a shorter jump is seen more than it helps. */
const MIN_REMOVED_SEC = 0.2;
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
export function cutProblems(words: Words, edges: Readonly<Record<string, number>>): string[] {
  return Object.entries(edges).flatMap(([name, at]) => {
    const index = words.findIndex((w) => at > w.start + TOLERANCE_SEC && at < w.end - TOLERANCE_SEC);
    const word = words[index];
    if (!word) return [];
    const [before, after] = around(words, index);
    return [`${name} ${at} splits "${word.word}": use ${before} or ${after}`];
  });
}

/** Pauses worth removing from a section, with some air left. Where a word was heard, nothing is removed. */
export function pauses(words: Words, voice: readonly Span[], { start, end }: Span): Section["cuts"] {
  return voice.flatMap((before, i) => {
    const after = voice[i + 1];
    if (!after || before.end < start || after.start > end) return [];
    const [from_sec, to_sec] = [round(before.end + PAUSE_AIR_SEC), round(after.start - PAUSE_AIR_SEC)];
    const heard = words.some((w) => w.start < to_sec && w.end > from_sec);
    return heard || to_sec - from_sec < MIN_REMOVED_SEC ? [] : [{ from_sec, to_sec }];
  });
}

/** "12.3 Pierdes 12.8 un 77%": the second at which each word of a section starts. */
export const wordTimes = (words: Words, { start, end }: Span): string =>
  words
    .filter((w) => w.start >= start && w.start < end)
    .map((w) => `${w.start.toFixed(1)} ${w.word}`)
    .join(" ");

/** Words that stay in the section, timed as they are heard in the finished clip. */
export function wordsBetween(words: Words, section: Section, fps: number): Words {
  const place = toClip(section, fps);
  const removed = (at: number) => section.cuts.some((c) => at > c.from_sec && at < c.to_sec);
  return words
    .filter((w) => {
      const middle = (w.start + w.end) / 2;
      return middle >= section.in_sec && middle < section.out_sec && !removed(middle);
    })
    .map((w) => ({ word: w.word, start: round(place(w.start)), end: round(place(w.end)) }));
}
