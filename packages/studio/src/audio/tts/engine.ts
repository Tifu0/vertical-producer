import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { workspaceDir } from "../../paths.js";
import { normalize } from "../normalize/index.js";
import type { Transcript } from "../transcribe.js";

/** `text` ya va normalizado: sin cifras ni símbolos. */
export type Line = { text: string; voiceId: string; locale: "es" | "en" };
export type TtsEngine = {
  /** Motor y versión de los pesos: si cambian, la caché deja de valer. */
  id: string;
  synthesize: (line: Line & { seed: number }) => Promise<Buffer>;
};
/** `words` es lo que se oye, tal como lo escribe Whisper («49», «GPT»): sirve para sincronizar, no como guion. */
export type Take = { wav: string; words: Transcript["words"] };

const MAX_TAKES = 3;
const MAX_WORD_ERROR = 0.1;

/** Whisper escribe «49 €» o «GPT» aunque oiga palabras, así que se normaliza antes de comparar. */
function toWords(text: string, locale: Line["locale"]): string[] {
  let spoken = "";
  try {
    spoken = normalize(text, locale);
  } catch {
    // Silencio: no hay nada que normalizar.
  }
  return (
    spoken
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .match(/[\p{L}']+/gu) ?? []
  );
}

/** Palabras cambiadas, perdidas o añadidas, entre las que había que decir. */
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

/** Locuta un texto y comprueba que se entiende. Repite la toma si no; a la tercera, falla. */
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
  if (existsSync(timings)) return { wav, words: JSON.parse(readFileSync(timings, "utf8")) };

  mkdirSync(cache, { recursive: true });
  const partial = join(cache, `${randomUUID()}.partial.wav`);
  const expected = toWords(line.text, line.locale);
  let heard = "";
  try {
    for (let seed = 1; seed <= MAX_TAKES; seed++) {
      writeFileSync(partial, await engine.synthesize({ ...line, seed }));
      const transcript = await transcribe(partial, line.locale);
      if (wordError(expected, toWords(transcript.text, line.locale)) <= MAX_WORD_ERROR) {
        renameSync(partial, wav);
        // Los tiempos se escriben al final: su presencia indica que la toma está completa.
        writeFileSync(timings, JSON.stringify(transcript.words));
        return { wav, words: transcript.words };
      }
      heard = transcript.text;
    }
  } finally {
    rmSync(partial, { force: true });
  }
  throw new Error(`tras ${MAX_TAKES} tomas la voz no dice «${line.text}»; en la última se oye «${heard}»`);
}
