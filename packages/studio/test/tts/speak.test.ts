import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  voice: [],
  speech: text !== "",
});
const line = { text: "Pagas cuarenta y nueve euros", voiceId: "a", locale: "es" } as const;

/** An engine whose takes sound, in order, as `takes` says. */
function studio(...takes: string[]) {
  const seeds: number[] = [];
  return {
    seeds,
    engine: {
      id: "fake-1",
      synthesize: async ({ seed }: Line & { seed: number }) => {
        seeds.push(seed);
        return Buffer.from(`take ${seeds.length}`);
      },
    },
    transcribe: async (wav: string) => heard(takes[Number(readFileSync(wav, "utf8").slice(5)) - 1] ?? ""),
  };
}

test("a good take is stored with its timings", async () => {
  const s = studio("Pagas 49 euros.");
  const take = await speak(dir, line, s.engine, s.transcribe);
  expect(readFileSync(take.wav, "utf8")).toBe("take 1");
  expect(take.words).toEqual([{ word: "Pagas 49 euros.", start: 0, end: 1 }]);
});

test("a bad take is repeated with another seed", async () => {
  const s = studio("Pagas noventa euros", "", "Pagas cuarenta y nueve euros");
  const take = await speak(dir, line, s.engine, s.transcribe);
  expect(readFileSync(take.wav, "utf8")).toBe("take 3");
  expect(new Set(s.seeds).size).toBe(3);
});

test("after the third bad take it stops and leaves nothing in the cache", async () => {
  const s = studio("mal", "", "otra cosa");
  await expect(speak(dir, line, s.engine, s.transcribe)).rejects.toThrow('"otra cosa"');
  expect(s.seeds).toHaveLength(3);
  const again = studio("Pagas cuarenta y nueve euros");
  await speak(dir, line, again.engine, again.transcribe);
  expect(again.seeds).toHaveLength(1);
});

test("the same text, voice and engine come from the cache; if anything changes, they do not", async () => {
  const text = "Pagas cuarenta y nueve euros";
  const s = studio(text, text, text, text, text);
  const first = await speak(dir, line, s.engine, s.transcribe);
  expect(await speak(dir, line, s.engine, s.transcribe)).toEqual(first);
  expect(s.seeds).toHaveLength(1);
  await speak(dir, { ...line, voiceId: "b" }, s.engine, s.transcribe);
  await speak(dir, { ...line, text: `${text}.` }, s.engine, s.transcribe);
  await speak(dir, line, { ...s.engine, id: "fake-2" }, s.transcribe);
  expect(s.seeds).toHaveLength(4);
  expect(existsSync(first.wav)).toBe(true);
});

test("a cache file that a crash left full of zeros is not used: the line is voiced again", async () => {
  const text = "Pagas cuarenta y nueve euros";
  const s = studio(text, text);
  const { wav, words } = await speak(dir, line, s.engine, s.transcribe);
  const timings = wav.replace(/wav$/, "json");
  writeFileSync(timings, Buffer.alloc(40));
  expect((await speak(dir, line, s.engine, s.transcribe)).words).toEqual(words);
  expect(s.seeds).toHaveLength(2);
  expect(JSON.parse(readFileSync(timings, "utf8"))).toEqual(words);
});

test("a name may be heard with another spelling, but the rest of the sentence may not change", async () => {
  const named = { ...line, text: "PortfolioMaster lo reúne en un solo lugar." };
  const good = studio("Porfolio Master lo reúne en un solo lugar.");
  await speak(dir, named, good.engine, good.transcribe);
  expect(good.seeds).toHaveLength(1);
  const other = { ...line, text: "PortfolioMaster no cobra comisiones." };
  const bad = "Porfolio Master cobra comisiones.";
  const lost = studio(bad, bad, bad);
  await expect(speak(dir, other, lost.engine, lost.transcribe)).rejects.toThrow("3 takes");
  const plain = { ...line, text: "Lo hemos comprado en un solo lugar" };
  const changed = "Lo hemos comparado en un solo lugar";
  const s = studio(changed, changed, changed);
  await expect(speak(dir, plain, s.engine, s.transcribe)).rejects.toThrow("3 takes");
});

test("a short name may be written another way if it sounds the same", async () => {
  const named = { ...line, text: "Pone Toni." };
  const same = studio("Pone Tony.");
  await speak(dir, named, same.engine, same.transcribe);
  expect(same.seeds).toHaveLength(1);
  const other = studio("Pone Tomi.", "Pone Tomi.", "Pone Tomi.");
  await expect(speak(dir, { ...named, voiceId: "b" }, other.engine, other.transcribe)).rejects.toThrow(
    "3 takes",
  );
});
