import { join } from "node:path";
import { expect, test } from "vitest";
import { startZonos } from "../../src/audio/tts/zonos3.js";

const fake = (mode: string) => [
  process.execPath,
  "--import",
  "tsx",
  join(import.meta.dirname, "fake-zonos.ts"),
  mode,
];
const line = { text: "hola", voiceId: "default_1", locale: "en", seed: 2 } as const;

test("pide la voz, el idioma y la semilla, y devuelve el WAV", async () => {
  const engine = await startZonos(fake("bien"));
  try {
    const wav = await engine.synthesize(line);
    expect(JSON.parse(wav.subarray(12).toString())).toEqual({
      text: "hola",
      language: "en_us",
      speaker_embedding_id: "default_1",
      stream: false,
      format: "wav",
      seed: 2,
    });
  } finally {
    await engine.close();
  }
}, 30_000);

test("si el servidor se cae a mitad, el error lo dice", async () => {
  const engine = await startZonos(fake("cae"));
  await expect(engine.synthesize(line)).rejects.toThrow("se ha cerrado (código 9)");
  await engine.close();
}, 30_000);

test("una respuesta que no es WAV se rechaza", async () => {
  const engine = await startZonos(fake("no-wav"));
  await expect(engine.synthesize(line)).rejects.toThrow("no ha devuelto un WAV");
  await engine.close();
}, 30_000);

test("si no arranca, enseña el motivo", async () => {
  await expect(startZonos(fake("no-arranca"))).rejects.toThrow("falta backbone.gguf");
}, 30_000);

test("si no está instalado, dice cómo instalarlo", async () => {
  await expect(startZonos([join(import.meta.dirname, "no-existe")])).rejects.toThrow(
    "tools/zonos3/README.md",
  );
});
