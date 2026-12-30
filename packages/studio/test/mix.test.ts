import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { ffmpeg, mediaDuration } from "../src/ffmpeg.js";
import { type Mix, mixScenes } from "../src/master/mix.js";

let dir: string;
const at = (name: string) => join(dir, name);
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "vs mezcla' "));
  for (const name of ["a.mp4", "b.mp4"])
    ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=108x192:r=30", "-t", "3", "-c:v", "libx264", at(name)]);
  // Tonos distintos: así se mide cada pista por separado dentro de la mezcla.
  ffmpeg(["-f", "lavfi", "-i", "sine=f=2000:r=24000", "-t", "2", at("voz.wav")]);
  ffmpeg(["-f", "lavfi", "-i", "sine=f=200,volume=-20dB", "-t", "1", at("musica.wav")]);
  ffmpeg(["-f", "lavfi", "-i", "sine=f=8000", "-t", "0.2", at("golpe.wav")]);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Nivel de una frecuencia durante 0,3 s. Todas las ventanas miden lo mismo para poder compararlas. */
function level(file: string, hz: number, start: number): number {
  const filter = `atrim=${start}:${start + 0.3},bandpass=f=${hz}:w=100,bandpass=f=${hz}:w=100,volumedetect`;
  return Number(/mean_volume: (-?[\d.]+)/.exec(ffmpeg(["-i", file, "-af", filter, "-f", "null", "-"]))?.[1]);
}
const base = (): Mix => ({
  videos: [at("a.mp4"), at("b.mp4")],
  duration: 6,
  voices: [{ file: at("voz.wav"), at: 3, duration: 2 }],
  music: { file: at("musica.wav"), ducking: true },
  sfx: [{ file: at("golpe.wav"), at: 1, gainDb: -6 }],
});

test("cada sonido cae en su sitio y la música cubre todo el vídeo y baja con la voz", () => {
  const output = at("mezcla.mkv");
  mixScenes(base(), output);
  expect(mediaDuration(output)).toBeCloseTo(6, 1);
  expect(level(output, 2000, 4)).toBeGreaterThan(level(output, 2000, 2.6) + 30);
  expect(level(output, 2000, 4)).toBeGreaterThan(level(output, 2000, 5.2) + 30);
  expect(level(output, 8000, 1)).toBeGreaterThan(level(output, 8000, 2) + 20);
  const alone = level(output, 200, 2);
  expect(alone).toBeGreaterThan(-45);
  expect(level(output, 200, 4)).toBeLessThan(alone - 6);
  expect(level(output, 200, 5.6)).toBeGreaterThan(alone - 1);
});

test("sin ducking la música no baja, y sin música solo queda la voz", () => {
  const flat = at("plana.mkv");
  mixScenes({ ...base(), music: { file: at("musica.wav"), ducking: false } }, flat);
  expect(Math.abs(level(flat, 200, 4) - level(flat, 200, 2))).toBeLessThan(1);
  const bare = at("voz.mkv");
  mixScenes({ ...base(), music: null, sfx: [] }, bare);
  expect(level(bare, 200, 1)).toBeLessThan(-60);
});
