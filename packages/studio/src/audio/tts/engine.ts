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
/** Whisper spells a name as it can, "Porfolio Master" for "PortfolioMaster": one letter in eight may change. */
const LETTERS_PER_ERROR = 8;
/** Pieces into which a name can be heard. */
const MAX_PIECES = 3;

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

type Same = (expected: string, heard: string) => boolean;

/** Changes, losses and additions that turn one list into the other. A name can be heard in several pieces. */
function distance(expected: readonly string[], heard: readonly string[], same: Same): number {
  let row = [0, ...heard.map((_, i) => i + 1)];
  expected.forEach((word, i) => {
    const next = [i + 1];
    heard.forEach((other, j) => {
      const costs = [(row[j] ?? 0) + (same(word, other) ? 0 : 1), (row[j + 1] ?? 0) + 1, (next[j] ?? 0) + 1];
      for (let start = j - 1; start >= Math.max(0, j - MAX_PIECES + 1); start--)
        if (same(word, heard.slice(start, j + 1).join(""))) costs.push(row[start] ?? 0);
      next.push(Math.min(...costs));
    });
    row = next;
  });
  return row.at(-1) ?? 0;
}

/** Spellings that sound the same in Spanish: whoever hears "Tony" has heard "Toni". */
const bySound = (word: string) =>
  word
    .replace(/(?<!c)h/g, "")
    .replaceAll("y", "i")
    .replaceAll("v", "b")
    .replace(/qu(?=[ei])|c(?![eihz])/g, "k");

/** Only for names, which are the words with a capital: in the rest, one letter can change the meaning. */
function sameIn(line: Line): Same {
  const names = new Set(
    (line.text.match(/\S*\p{Lu}\S*/gu) ?? []).flatMap((name) => toWords(name, line.locale)),
  );
  return (expected, heard) =>
    expected === heard ||
    (names.has(expected) &&
      distance([...bySound(expected)], [...bySound(heard)], (a, b) => a === b) <=
        Math.floor(expected.length / LETTERS_PER_ERROR));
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
  const same = sameIn(line);
  let heard = "";
  try {
    for (let seed = 1; seed <= MAX_TAKES; seed++) {
      writeFileSync(partial, await engine.synthesize({ ...line, seed }), { flush: true });
      const transcript = await transcribe(partial, line.locale);
      if (
        distance(expected, toWords(transcript.text, line.locale), same) / expected.length <=
        MAX_WORD_ERROR
      ) {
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
