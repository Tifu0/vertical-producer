import { statSync } from "node:fs";
import { ffprobe } from "../ffmpeg.js";
import { inspectContainer } from "../master/measure.js";
import { type Check, check } from "./check.js";

const MAX_BYTES = 300 * 1024 ** 2;

type Stream = {
  codec_type: string;
  codec_name: string;
  profile?: string;
  pix_fmt?: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  sample_rate?: string;
};
type Probe = { streams: Stream[]; format: { duration: string } };

/** Formato, duración y peso. */
export function containerChecks(file: string): { duration: number; checks: Check[] } {
  const { streams, format } = JSON.parse(ffprobe(file)) as Probe;
  const video = streams.find((s) => s.codec_type === "video");
  const audio = streams.find((s) => s.codec_type === "audio");
  if (!video || !audio) throw new Error("el vídeo necesita imagen y sonido");

  const size = `${video.width}x${video.height}`;
  const [frames = 0, seconds = 1] = (video.avg_frame_rate ?? "0/1").split("/").map(Number);
  const fps = Math.round((frames / seconds) * 100) / 100;
  const videoCodec = `${video.codec_name} ${video.profile}`;
  const audioCodec = `${audio.codec_name} ${audio.sample_rate}`;
  const duration = Number(format.duration);
  const bytes = statSync(file).size;
  const { moovFirst, editLists } = inspectContainer(file);

  return {
    duration,
    checks: [
      check("resolution", size === "1080x1920", { measured: size, expected: "1080x1920" }),
      check("fps", fps >= 23 && fps <= 60, { measured: fps, expected: "23-60" }),
      check("video_codec", videoCodec === "h264 High", { measured: videoCodec, expected: "h264 High" }),
      check("pixel_format", video.pix_fmt === "yuv420p", {
        measured: video.pix_fmt ?? null,
        expected: "yuv420p",
      }),
      check("audio_codec", audioCodec === "aac 48000", { measured: audioCodec, expected: "aac 48000" }),
      check("duration", duration >= 3 && duration <= 180, { measured: duration, expected: "3-180 s" }),
      check("file_size", bytes < MAX_BYTES, { measured: bytes, expected: `< ${MAX_BYTES} bytes` }),
      check("moov_first", moovFirst, { measured: moovFirst, expected: "moov antes de mdat" }),
      check("no_edit_list", editLists === 0, { measured: editLists, expected: "0" }),
    ],
  };
}
