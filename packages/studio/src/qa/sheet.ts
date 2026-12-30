import { ffmpeg } from "../ffmpeg.js";

const COLUMNS = 4;
const ROWS = 3;

/** Hoja de 12 fotogramas repartidos por todo el vídeo, para revisarlo sin abrirlo. */
export function contactSheet(video: string, duration: number, output: string): void {
  const filter = `fps=${(COLUMNS * ROWS) / duration},scale=270:-2,tile=${COLUMNS}x${ROWS}`;
  ffmpeg(["-y", "-i", video, "-vf", filter, "-frames:v", "1", "-q:v", "4", output]);
}
