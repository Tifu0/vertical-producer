import type { Transcript } from "../audio/transcribe.js";

type Words = Transcript["words"];
export type Span = { start: number; end: number };

const WHOLE_SEC = 1800;
const CHUNK_SEC = 1200;
const OVERLAP_SEC = 60;

/** Long videos are transcribed in chunks: memory stays flat and a failure does not lose what was done. */
export function planChunks(duration: number): Span[] {
  if (duration <= WHOLE_SEC) return [{ start: 0, end: duration }];
  const chunks: Span[] = [];
  let start = 0;
  while (start + CHUNK_SEC < duration) {
    chunks.push({ start, end: start + CHUNK_SEC });
    start += CHUNK_SEC - OVERLAP_SEC;
  }
  return [...chunks, { start, end: duration }];
}

/** Middle of the longest pause inside the span: there a small timing difference cannot swap words. */
function longestPause(words: Words, { start, end }: Span): number {
  const inside = words.filter((w) => w.end > start && w.start < end);
  const edges = [start, ...inside.flatMap((w) => [w.start, w.end]), end];
  let best = { length: -1, at: (start + end) / 2 };
  for (let i = 0; i < edges.length; i += 2) {
    const [from, to] = [edges[i] ?? start, edges[i + 1] ?? end];
    if (to - from > best.length) best = { length: to - from, at: (from + to) / 2 };
  }
  return best.at;
}

/** The voice of all chunks. Both hear the overlap, so what they share is joined. */
export function mergeVoice(chunks: readonly { voice: readonly Span[] }[]): Span[] {
  const merged: Span[] = [];
  for (const span of chunks.flatMap((c) => c.voice).sort((a, b) => a.start - b.start)) {
    const last = merged.at(-1);
    if (last && span.start <= last.end) last.end = Math.max(last.end, span.end);
    else merged.push({ ...span });
  }
  return merged;
}

const plain = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Joins the words of all chunks, already in seconds of the whole video. */
export function mergeChunks(chunks: readonly (Span & { words: Words })[]): Words {
  let merged: Words = [];
  let reached = 0;
  for (const { start, end, words } of chunks) {
    const seam = merged.length > 0 ? longestPause(merged, { start, end: reached }) : start;
    const middle = (w: Words[number]) => (w.start + w.end) / 2;
    merged = merged.filter((w) => middle(w) < seam);
    const last = merged.at(-1);
    const rest = words.filter((w) => middle(w) >= seam);
    const [first] = rest;
    if (last && first && first.start < last.end && plain(first.word) === plain(last.word)) rest.shift();
    merged.push(...rest);
    reached = end;
  }
  return merged;
}
