import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { workspaceDir } from "../../paths.js";
import { normalize } from "../normalize/index.js";
import type { Transcript } from "../transcribe.js";

/** `text` is already normalized: no digits or symbols. */
export type Line = { text: string; voiceId: string; locale: "es" | "en" };
export type TtsEngine = {
  /** Engine and version of the weights: if they change, the cache is no longer valid. */
  id: string;
  synthesize: (line: Line & { seed: number }) => Promise<Buffer>;
};
/** `words` is what is heard, as Whisper writes it ("49", "GPT"): useful for syncing, not as a script. */
export type Take = { wav: string; words: Transcript["words"] };

const MAX_TAKES = 3;
const MAX_WORD_ERROR = 0.1;

/** Whisper writes "49 €" or "GPT" even when it hears words, so it is normalized before comparing. */
function toWords(text: string, locale: Line["locale"]): string[] {
  let spoken = "";
  try {
    spoken = normalize(text, locale);
  } catch {
    // Silence: there is nothing to normalize.
  }
  return (
    spoken
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .match(/[\p{L}']+/gu) ?? []
  );
}

/** Words changed, lost or added, over the words that had to be said. */
function wordError(expected: readonly string[], heard: readonly string[]): number {
  let row = [0, ...heard.map((_, i) => i + 1)];
  expected.forEach((word, i) => {
    const next = [i + 1];
    heard.forEach((other, j) => {
      const swap = (row[j] ?? 0) + (word === other ? 0 : 1);
      next.push(Math.min(swap, (row[j + 1] ?? 0) + 1, (next[j] ?? 0) + 1));
    });
    row = next;
  });
  return (row.at(-1) ?? 0) / expected.length;
}

/** Timings of a finished take. If the PC goes down while they are being written, the file can end up full of zeros. */
function readTimings(path: string): Transcript["words"] | null {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

/** Voices a text and checks that it is intelligible. Repeats the take if not; fails on the third. */
export async function speak(
  root: string,
  line: Line,
  engine: TtsEngine,
  transcribe: (wav: string, locale: Line["locale"]) => Promise<Transcript>,
): Promise<Take> {
  const key = createHash("sha256")
    .update(JSON.stringify([engine.id, line.voiceId, line.locale, line.text]))
    .digest("hex");
  const cache = join(workspaceDir(root), "cache", "tts");
  const wav = join(cache, `${key}.wav`);
  const timings = join(cache, `${key}.json`);
  const words = readTimings(timings);
  if (words) return { wav, words };

  mkdirSync(cache, { recursive: true });
  const partial = join(cache, `${randomUUID()}.partial.wav`);
  const expected = toWords(line.text, line.locale);
  let heard = "";
  try {
    for (let seed = 1; seed <= MAX_TAKES; seed++) {
      writeFileSync(partial, await engine.synthesize({ ...line, seed }), { flush: true });
      const transcript = await transcribe(partial, line.locale);
      if (wordError(expected, toWords(transcript.text, line.locale)) <= MAX_WORD_ERROR) {
        renameSync(partial, wav);
        // The timings are written last, with the voice already on the disk: their presence shows that the take is complete.
        writeFileSync(timings, JSON.stringify(transcript.words), { flush: true });
        return { wav, words: transcript.words };
      }
      heard = transcript.text;
    }
  } finally {
    rmSync(partial, { force: true });
  }
  throw new Error(
    `after ${MAX_TAKES} takes the voice does not say "${line.text}"; the last one sounds like "${heard}"`,
  );
}
