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
    const engine = zonosEngine(fake("bien"));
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

test("si el servidor se cae a mitad, el error lo dice", async () => {
  const engine = zonosEngine(fake("cae"));
  await expect(engine.synthesize(line)).rejects.toThrow("se ha cerrado (código 9)");
  await engine.close();
}, 30_000);

test("una respuesta que no es WAV se rechaza", async () => {
  const engine = zonosEngine(fake("no-wav"));
  await expect(engine.synthesize(line)).rejects.toThrow("no ha devuelto un WAV");
  await engine.close();
}, 30_000);

test("si no arranca, enseña el motivo", async () => {
  await expect(zonosEngine(fake("no-arranca")).synthesize(line)).rejects.toThrow("falta backbone.gguf");
}, 30_000);

test("si no está instalado, dice cómo instalarlo", async () => {
  await expect(zonosEngine([join(import.meta.dirname, "no-existe")]).synthesize(line)).rejects.toThrow(
    "tools/zonos3/README.md",
  );
});

test("el servidor no arranca hasta la primera frase: con todo en caché no se carga el modelo", async () => {
  await zonosEngine([join(import.meta.dirname, "no-existe")]).close();
});
