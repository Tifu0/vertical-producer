import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { run } from "../src/cli.js";
import { encodeMaster } from "../src/master/encode.js";
import { inspectContainer, measureLoudness } from "../src/master/measure.js";

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "vs-master-"));
  mkdirSync(join(dir, "workspace"));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function tool(name: string, args: string[]): string {
  const result = spawnSync(name, args, { encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr ?? String(result.error));
  return result.stdout;
}

type Clip = { size?: string; audio?: string; flags?: string[] };

function clip(name: string, { size = "640x360", audio = "sine=f=440", flags = [] }: Clip): string {
  const path = join(dir, "workspace", `${name}.mp4`);
  const inputs = ["-f", "lavfi", "-i", `testsrc2=s=${size}:r=30`, "-f", "lavfi", "-i", audio];
  const codecs = ["-c:v", "libx264", "-preset", "ultrafast", "-bf", "2", "-c:a", "aac"];
  tool("ffmpeg", ["-v", "error", ...inputs, "-t", "4", ...codecs, ...flags, path]);
  return path;
}

test.each<[string, Clip]>([
  ["muy-bajo", { audio: "sine=f=440,volume=-35dB" }],
  ["muy-alto", { size: "640x480", audio: "anoisesrc=c=pink:a=1,volume=12dB" }],
  ["mono-44100", { audio: "anoisesrc=c=pink:r=44100,aformat=channel_layouts=mono" }],
  ["vertical-estereo", { size: "360x640", audio: "sine=f=440,aformat=channel_layouts=stereo" }],
])(
  "%s sale con el formato del máster",
  (name, options) => {
    const output = join(dir, "workspace", `${name}-master.mp4`);
    encodeMaster(clip(name, options), output);

    const loudness = measureLoudness(output);
    expect(Math.abs(loudness.lufs + 16)).toBeLessThanOrEqual(1);
    expect(loudness.truePeak).toBeLessThanOrEqual(-1);
    expect(inspectContainer(output)).toEqual({ moovFirst: true, editLists: 0 });

    const probe = JSON.parse(tool("ffprobe", ["-v", "error", "-show_streams", "-of", "json", output]));
    expect(probe.streams).toMatchObject([
      { codec_name: "h264", profile: "High", pix_fmt: "yuv420p", width: 1080, height: 1920 },
      { codec_name: "aac", sample_rate: "48000", channels: 2 },
    ]);
    const [video, audio] = probe.streams.map((s: { start_time: string }) => Number(s.start_time));
    expect(Math.abs(video - audio)).toBeLessThan(0.04);
  },
  60_000,
);

test("el analizador detecta moov al final y edit lists", () => {
  const path = clip("sin-preparar", {});
  const container = inspectContainer(path);
  expect(container.moovFirst).toBe(false);
  expect(container.editLists).toBeGreaterThan(0);
});

test("un clip en silencio se rechaza con un motivo claro", () => {
  const input = clip("silencio", { audio: "anullsrc" });
  expect(() => encodeMaster(input, join(dir, "workspace", "no.mp4"))).toThrow("silencio");
});

test("vs master trabaja dentro del espacio y rechaza rutas externas", async () => {
  clip("cli", {});
  const lines: string[] = [];
  const print = (line: string) => lines.push(line);
  expect(await run(["master", "workspace/cli.mp4", "workspace/out/cli.mp4"], dir, print)).toBe(0);
  expect(inspectContainer(join(dir, "workspace", "out", "cli.mp4")).moovFirst).toBe(true);
  expect(await run(["master", "../cli.mp4", "workspace/x.mp4"], dir, print)).toBe(1);
  expect(lines.at(-1)).toContain("ruta no permitida");
}, 60_000);
