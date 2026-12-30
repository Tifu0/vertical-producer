import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { Transcript } from "../../src/audio/transcribe.js";
import { type Line, speak } from "../../src/audio/tts/engine.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "vs-tts-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

const heard = (text: string): Transcript => ({
  text,
  words: text ? [{ word: text, start: 0, end: 1 }] : [],
  speech: text !== "",
});
const line = { text: "Pagas cuarenta y nueve euros", voiceId: "a", locale: "es" } as const;

/** Un motor cuyas tomas se oyen, por orden, como dice `takes`. */
function studio(...takes: string[]) {
  const seeds: number[] = [];
  return {
    seeds,
    engine: {
      id: "falso-1",
      synthesize: async ({ seed }: Line & { seed: number }) => {
        seeds.push(seed);
        return Buffer.from(`toma ${seeds.length}`);
      },
    },
    transcribe: async (wav: string) => heard(takes[Number(readFileSync(wav, "utf8").slice(5)) - 1] ?? ""),
  };
}

test("una toma buena se guarda con sus tiempos", async () => {
  const s = studio("Pagas 49 euros.");
  const take = await speak(dir, line, s.engine, s.transcribe);
  expect(readFileSync(take.wav, "utf8")).toBe("toma 1");
  expect(take.words).toEqual([{ word: "Pagas 49 euros.", start: 0, end: 1 }]);
});

test("una toma mala se repite con otra semilla", async () => {
  const s = studio("Pagas noventa euros", "", "Pagas cuarenta y nueve euros");
  const take = await speak(dir, line, s.engine, s.transcribe);
  expect(readFileSync(take.wav, "utf8")).toBe("toma 3");
  expect(new Set(s.seeds).size).toBe(3);
});

test("a la tercera toma mala se para y no deja nada en la caché", async () => {
  const s = studio("mal", "", "otra cosa");
  await expect(speak(dir, line, s.engine, s.transcribe)).rejects.toThrow("«otra cosa»");
  expect(s.seeds).toHaveLength(3);
  const again = studio("Pagas cuarenta y nueve euros");
  await speak(dir, line, again.engine, again.transcribe);
  expect(again.seeds).toHaveLength(1);
});

test("el mismo texto, voz y motor sale de la caché; si cambia algo, no", async () => {
  const text = "Pagas cuarenta y nueve euros";
  const s = studio(text, text, text, text, text);
  const first = await speak(dir, line, s.engine, s.transcribe);
  expect(await speak(dir, line, s.engine, s.transcribe)).toEqual(first);
  expect(s.seeds).toHaveLength(1);
  await speak(dir, { ...line, voiceId: "b" }, s.engine, s.transcribe);
  await speak(dir, { ...line, text: `${text}.` }, s.engine, s.transcribe);
  await speak(dir, line, { ...s.engine, id: "falso-2" }, s.transcribe);
  expect(s.seeds).toHaveLength(4);
  expect(existsSync(first.wav)).toBe(true);
});
