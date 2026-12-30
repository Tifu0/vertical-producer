import { mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { ffmpeg } from "../ffmpeg.js";
import { loudnormFilter } from "./measure.js";

const FIT =
  "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p";
// No B-frames: with no edit list to compensate, they would delay the video 67 ms behind the audio.
const VIDEO =
  "-c:v libx264 -profile:v high -level:v 4.2 -crf 18 -maxrate 14M -bufsize 28M -g 60 -bf 0 -flags +cgop";
const AUDIO = "-c:a aac -b:a 128k -ar 48000 -ac 2";
const CONTAINER = "-use_editlist 0 -movflags +faststart -f mp4";

export function encodeMaster(input: string, output: string): void {
  const loudnorm = loudnormFilter(input);
  mkdirSync(dirname(output), { recursive: true });
  // If it is interrupted, no incomplete master is left under the final name.
  const partial = `${output}.part`;
  try {
    ffmpeg([
      ...["-y", "-i", input, "-map", "0:v:0", "-map", "0:a:0", "-vf", FIT, "-af", loudnorm],
      ...`${VIDEO} ${AUDIO} ${CONTAINER}`.split(" "),
      partial,
    ]);
    renameSync(partial, output);
  } finally {
    rmSync(partial, { force: true });
  }
}
