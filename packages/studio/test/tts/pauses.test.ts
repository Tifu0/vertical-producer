import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { shortenPauses } from "../../src/audio/tts/pauses.js";
import { ffmpeg, ffmpegBytes, mediaDuration } from "../../src/ffmpeg.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "vs-pauses-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

/** Two beeps of 0.5 s with this silence between them, and 0.6 s of silence at each end. */
const voice = (pause: number) => {
  const beeps = `between(t,0.6,1.1)+between(t,${1.1 + pause},${1.6 + pause})`;
  const source = `aevalsrc='0.4*sin(2*PI*220*t)*(${beeps})':s=44100:d=${2.2 + pause}`;
  return ffmpegBytes(["-f", "lavfi", "-i", source, "-c:a", "pcm_s16le", "-f", "wav", "-"]);
};
const shorten = (pause: number) => {
  const file = join(dir, "short.wav");
  writeFileSync(file, shortenPauses(voice(pause)));
  const log = ffmpeg(["-i", file, "-af", "silencedetect=n=-45dB:d=0.02", "-f", "null", "-"]);
  const silences = [...log.matchAll(/silence_duration: ([\d.]+)/g)].map((match) => Number(match[1]));
  return { silences, duration: mediaDuration(file) };
};

test("a long pause and the ends are shortened, and the voice stays whole", () => {
  const { silences, duration } = shorten(1.5);
  expect(Math.max(...silences)).toBeLessThan(0.4);
  expect(duration - silences.reduce((sum, s) => sum + s, 0)).toBeCloseTo(1, 1);
});

test("a natural pause is not touched", () => {
  const { silences } = shorten(0.3);
  expect(silences.some((silence) => Math.abs(silence - 0.3) < 0.03)).toBe(true);
});
