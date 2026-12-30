import { mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { ffmpeg } from "../ffmpeg.js";
import { LOUDNORM, measureLoudness } from "./measure.js";

const FIT =
  "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p";
// Sin fotogramas B: al no haber edit list que lo compense, retrasarían el vídeo 67 ms respecto al audio.
const VIDEO =
  "-c:v libx264 -profile:v high -level:v 4.2 -crf 18 -maxrate 14M -bufsize 28M -g 60 -bf 0 -flags +cgop";
const AUDIO = "-c:a aac -b:a 128k -ar 48000 -ac 2";
const CONTAINER = "-use_editlist 0 -movflags +faststart -f mp4";

export function encodeMaster(input: string, output: string): void {
  const m = measureLoudness(input);
  if (!Number.isFinite(m.lufs)) throw new Error("el audio está en silencio y no se puede normalizar");
  const measured = `measured_I=${m.lufs}:measured_TP=${m.truePeak}:measured_LRA=${m.range}`;
  const loudnorm = `${LOUDNORM}:${measured}:measured_thresh=${m.threshold}:offset=${m.offset}:linear=true`;

  mkdirSync(dirname(output), { recursive: true });
  // Si se corta a mitad, no queda un máster incompleto con el nombre bueno.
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
