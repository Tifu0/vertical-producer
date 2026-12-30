import { join } from "node:path";
import { expect, test } from "vitest";
import { zonosEngine } from "../../src/audio/tts/zonos3.js";

const fake = (mode: string) => [
  process.execPath,
  "--import",
  "tsx",
  join(import.meta.dirname, "fake-zonos.ts"),
  mode,
];
const line = { text: "hola", voiceId: "default_1", locale: "en", seed: 2 } as const;

test.each([
  ["es", "es", { temperature: 1, top_p: 0.9, controls: { "expressive.expressive": 6 } }],
  ["en", "en_us", { speaker_mode: "embedding", controls: { "pitch.pitch_range": 2 } }],
] as const)(
  "asks for the voice, seed and delivery chosen for %s, and returns the WAV",
  async (locale, language, delivery) => {
    const engine = zonosEngine(fake("ok"));
    try {
      const wav = await engine.synthesize({ ...line, locale });
      expect(JSON.parse(wav.subarray(12).toString())).toEqual({
        text: "hola",
        language,
        speaker_embedding_id: "default_1",
        stream: false,
        format: "wav",
        seed: 2,
        ...delivery,
      });
    } finally {
      await engine.close();
    }
  },
  30_000,
);

test("the engine id carries the delivery, so audio cached with another one is not reused", () => {
  expect(zonosEngine([]).id).toContain('"expressive.expressive":6');
});

test("if the server crashes midway, the error says so", async () => {
  const engine = zonosEngine(fake("cae"));
  await expect(engine.synthesize(line)).rejects.toThrow("has closed (code 9)");
  await engine.close();
}, 30_000);

test("a response that is not WAV is rejected", async () => {
  const engine = zonosEngine(fake("no-wav"));
  await expect(engine.synthesize(line)).rejects.toThrow("did not return a WAV");
  await engine.close();
}, 30_000);

test("if it does not start, it shows the reason", async () => {
  await expect(zonosEngine(fake("no-start")).synthesize(line)).rejects.toThrow("missing backbone.gguf");
}, 30_000);

test("if it is not installed, it says how to install it", async () => {
  await expect(zonosEngine([join(import.meta.dirname, "missing")]).synthesize(line)).rejects.toThrow(
    "tools/zonos3/README.md",
  );
});

test("the server does not start until the first line: with everything cached the model is not loaded", async () => {
  await zonosEngine([join(import.meta.dirname, "missing")]).close();
});
