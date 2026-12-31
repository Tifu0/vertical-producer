import { writeFileSync } from "node:fs";
import { ffmpeg } from "../ffmpeg.js";
import { cachedLoudness, measureLoudness } from "./measure.js";

export type Cue = { file: string; at: number; duration: number };
export type Mix = {
  videos: readonly string[];
  duration: number;
  voices: readonly Cue[];
  music: { file: string; ducking: boolean } | null;
  sfx: readonly { file: string; at: number; gainDb: number }[];
  lufsCache?: string;
};

const FADE_SEC = 0.03;
const VOICE_LUFS = -16;
// While the voice speaks, the compressor takes off about 10 dB more.
const MUSIC_LUFS = -24;
const DUCK = "sidechaincompress=threshold=0.03:ratio=6:attack=20:release=350";
const STEREO = "aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo";

/** Fixed gain, so voice and music keep the same distance whatever level the files have. */
function gainTo(target: number, file: string, lufsCache?: string): string {
  const { lufs } = lufsCache ? cachedLoudness(file, lufsCache) : measureLoudness(file);
  if (!Number.isFinite(lufs)) throw new Error(`${file} is silent`);
  return `volume=${(target - lufs).toFixed(2)}dB`;
}

const fades = (duration: number) =>
  `afade=t=in:d=${FADE_SEC},afade=t=out:st=${Math.max(0, duration - FADE_SEC)}:d=${FADE_SEC}`;
const delay = (at: number) => `adelay=${Math.round(at * 1000)}:all=1`;

/** Joins the scenes without re-encoding and mixes the sound. `output` is .mkv: it takes H.264 with lossless audio. */
export function mixScenes({ videos, duration, voices, music, sfx, lufsCache }: Mix, output: string): void {
  const list = `${output}.txt`;
  writeFileSync(
    list,
    videos.map((file) => `file '${file.replaceAll("\\", "/").replaceAll("'", "'\\''")}'\n`).join(""),
  );

  const inputs = ["-f", "concat", "-safe", "0", "-i", list];
  const filters: string[] = [];
  let next = 1;
  const add = (file: string, chain: string, label: string, options: string[] = []) => {
    inputs.push(...options, "-i", file);
    filters.push(`[${next++}:a]${STEREO},${chain}[${label}]`);
  };

  const whole = `apad,atrim=end=${duration}`;
  const tracks: string[] = [];
  voices.forEach((cue, i) => {
    add(
      cue.file,
      `${gainTo(VOICE_LUFS, cue.file, lufsCache)},${fades(cue.duration)},${delay(cue.at)}`,
      `v${i}`,
    );
  });
  if (voices.length > 0) {
    const labels = voices.map((_, i) => `[v${i}]`).join("");
    filters.push(`${labels}amix=inputs=${voices.length}:normalize=0,${whole}[voice]`);
    tracks.push("[voice]");
  }
  if (music) {
    const chain = `atrim=end=${duration},${gainTo(MUSIC_LUFS, music.file, lufsCache)},${fades(duration)}`;
    add(music.file, chain, "music", ["-stream_loop", "-1"]);
    if (music.ducking && voices.length > 0) {
      filters.push("[voice]asplit[spoken][key]", `[music][key]${DUCK}[ducked]`);
      tracks.splice(0, 1, "[spoken]", "[ducked]");
    } else tracks.push("[music]");
  }
  sfx.forEach((cue, i) => {
    add(cue.file, `volume=${cue.gainDb}dB,${delay(cue.at)}`, `s${i}`);
    tracks.push(`[s${i}]`);
  });
  if (tracks.length === 0) throw new Error("the video has no sound at all");
  filters.push(`${tracks.join("")}amix=inputs=${tracks.length}:normalize=0,${whole}[out]`);

  const graph = ["-filter_complex", filters.join(";"), "-map", "0:v:0", "-map", "[out]"];
  ffmpeg(["-y", ...inputs, ...graph, "-c:v", "copy", "-c:a", "pcm_s16le", output]);
}
