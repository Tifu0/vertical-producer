import { ffmpeg, ffprobe } from "../ffmpeg.js";

type Stream = {
  codec_type: string;
  width?: number;
  height?: number;
  side_data_list?: { rotation?: number }[];
};

/** Difference between two frames, from 0 to 1, from which it is another shot. */
const SHOT_CHANGE = 0.3;

/** Size as it is seen: phones record sideways and note the rotation separately. */
export function probe(file: string): { duration_sec: number; width: number; height: number } {
  const { streams, format } = JSON.parse(ffprobe(file)) as {
    streams: Stream[];
    format: { duration?: string };
  };
  const video = streams.find((s) => s.codec_type === "video");
  if (!video?.width || !video.height || !Number(format.duration)) throw new Error("it is not a video");
  if (!streams.some((s) => s.codec_type === "audio")) throw new Error("the video has no sound");
  const rotation = video.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0;
  const sideways = Math.abs(rotation) % 180 === 90;
  return {
    duration_sec: Number(format.duration),
    width: sideways ? video.height : video.width,
    height: sideways ? video.width : video.height,
  };
}

/** Seconds at which the shot changes. */
export function findShots(file: string): number[] {
  const filter = `scale=320:-2,select='gt(scene,${SHOT_CHANGE})',showinfo`;
  // If the size or colour of the picture changes, FFmpeg would restart the filter and lose the previous frame.
  const log = ffmpeg(["-reinit_filter", "0", "-i", file, "-map", "0:v:0", "-vf", filter, "-f", "null", "-"]);
  return [...log.matchAll(/ pts_time:([\d.]+)/g)].map((m) => Number(m[1]));
}

/** `first_pts=0` fills in the start if the sound begins later than the picture, so the times still match. */
export function extractSpeech(file: string, start: number, end: number, wav: string): void {
  const input = ["-ss", String(start), "-t", String(end - start), "-i", file];
  ffmpeg(["-y", ...input, "-map", "0:a:0", "-af", "aresample=16000:async=1:first_pts=0", "-ac", "1", wav]);
}
