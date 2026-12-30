import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { narrate } from "../../packages/studio/src/audio/tts/narrate.js";
import { renderVariant } from "../../packages/studio/src/commands/render.js";
import { ffmpeg, mediaDuration } from "../../packages/studio/src/ffmpeg.js";

const REPO = join(import.meta.dirname, "../..");
let root: string;

/** Voz de mentira: un tono con la duración que tendría la frase. */
const fakeVoice =
  (secondsPerLetter: number): typeof narrate =>
  async (folder, _engine, lines) =>
    lines.map(({ text }, i) => {
      const wav = join(folder, "workspace", `voz-${i}.wav`);
      const end = text.length * secondsPerLetter;
      ffmpeg(["-y", "-f", "lavfi", "-i", "anoisesrc=c=pink:r=24000", "-t", String(end), wav]);
      return { wav, words: [{ word: text, start: 0, end }] };
    });

const demo = () => {
  const manifest = JSON.parse(readFileSync(join(REPO, "tests/fixtures/manifests/demo-es.json"), "utf8"));
  manifest.audio.music_track = "assets/music/prueba.wav";
  return manifest;
};

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "vs-demo-"));
  for (const dir of ["compositions", "assets"]) cpSync(join(REPO, dir), join(root, dir), { recursive: true });
  for (const dir of ["workspace", "assets/music"]) mkdirSync(join(root, dir), { recursive: true });
  const track = join(root, "assets/music/prueba.wav");
  ffmpeg(["-f", "lavfi", "-i", "anoisesrc=c=brown", "-t", "5", track]);
  const file = join(root, "assets/licenses.json");
  const licenses = JSON.parse(readFileSync(file, "utf8"));
  const sha256 = createHash("sha256").update(readFileSync(track)).digest("hex");
  licenses["music/prueba.wav"] = { license: "MIT", source: "prueba", sha256, added: "2026-12-30" };
  writeFileSync(file, JSON.stringify(licenses));
});
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

test("el manifiesto de demostración produce un máster con el QA aprobado", async () => {
  const { mp4, report } = await renderVariant(root, demo(), null, fakeVoice(0.05));
  expect(report.checks.filter((c) => c.status !== "pass")).toMatchObject([
    { id: "banned_words", status: "warn", measured: "sin brief" },
  ]);
  const total = demo().scenes.reduce((sum: number, s: { duration_sec: number }) => sum + s.duration_sec, 0);
  expect(mediaDuration(join(root, mp4))).toBeCloseTo(total, 1);
  expect(existsSync(join(root, mp4, "../qa.json"))).toBe(true);
  expect(existsSync(join(root, mp4, "../mix.mkv"))).toBe(false);
}, 300_000);

test("si la voz no cabe o el contenido no es válido, falla antes de renderizar", async () => {
  await expect(renderVariant(root, demo(), null, fakeVoice(0.2))).rejects.toThrow(
    /sc_hook: .*duration_sec ≥/,
  );
  const unbacked = demo();
  unbacked.scenes[0].claim_ids = ["claim_inventado"];
  await expect(renderVariant(root, unbacked, null, fakeVoice(0.05))).rejects.toThrow("claims_backed");
}, 60_000);
