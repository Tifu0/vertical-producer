import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { importRecording } from "../../src/audio/tts/record.js";
import { parseSay } from "../../src/commands/say.js";
import { ffmpeg, mediaDuration } from "../../src/ffmpeg.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "vs-record-"));
  mkdirSync(join(root, "workspace"), { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

test("importRecording trims long pauses, caches timings, and rejects unsafe paths", async () => {
  const input = join(root, "workspace/voice.wav");
  ffmpeg([
    ...["-y", "-f", "lavfi", "-i", "sine=f=440:d=0.6"],
    ...["-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono:d=1.2"],
    ...["-f", "lavfi", "-i", "sine=f=440:d=0.6"],
    ...["-filter_complex", "[0:a][1:a][2:a]concat=n=3:v=0:a=1[a]", "-map", "[a]", input],
  ]);

  let calls = 0;
  const transcribe = async () => {
    calls++;
    return {
      text: "Hola mundo",
      words: [
        { word: "Hola", start: 0, end: 0.5 },
        { word: "mundo", start: 0.9, end: 1.4 },
      ],
      voice: [{ start: 0, end: 1.4 }],
      speech: true,
    };
  };

  const first = await importRecording(root, "workspace/voice.wav", "es", transcribe);
  expect(existsSync(first.wav)).toBe(true);
  expect(mediaDuration(first.wav)).toBeLessThan(2.0);
  expect(first).toMatchObject({
    text: "Hola mundo",
    words: [
      { word: "Hola", start: 0, end: 0.5 },
      { word: "mundo", start: 0.9, end: 1.4 },
    ],
  });
  expect(calls).toBe(1);

  const second = await importRecording(root, "workspace/voice.wav", "es", transcribe);
  expect(second.wav).toBe(first.wav);
  expect(calls).toBe(1);

  await expect(importRecording(root, "../outside.wav", "es", transcribe)).rejects.toThrow(/path not allowed/);

  expect(parseSay(["--from", "workspace/voice.wav", "--lang", "es"])).toEqual({
    from: "workspace/voice.wav",
    locale: "es",
    dryRun: false,
    text: undefined,
  });
  expect(parseSay(["--from", "workspace/voice.wav", "--dry-run"])).toBeNull();
  expect(parseSay(["--from", "workspace/voice.wav", "hola"])).toBeNull();
});
