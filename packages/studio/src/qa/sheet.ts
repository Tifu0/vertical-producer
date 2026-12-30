import { ffmpeg } from "../ffmpeg.js";

const COLUMNS = 4;
const ROWS = 3;
export const SHEET_FRAMES = COLUMNS * ROWS;

const tile = (fps: number, width: number) => [
  ...["-vf", `fps=${fps},scale=${width}:-2,tile=${COLUMNS}x${ROWS}`, "-frames:v", "1"],
];

/** Sheet of 12 frames spread over the whole video, to review it without opening it. */
export function contactSheet(video: string, duration: number, output: string): void {
  ffmpeg(["-y", "-i", video, ...tile(SHEET_FRAMES / duration, 270), "-q:v", "4", output]);
}

export function sheetAround(video: string, start: number, step: number, output: string): void {
  const section = ["-ss", String(start), "-t", String(SHEET_FRAMES * step), "-i", video];
  ffmpeg(["-y", ...section, "-map", "0:v:0", ...tile(1 / step, 480), output]);
}
