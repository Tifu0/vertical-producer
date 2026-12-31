import { ffmpegBytes } from "../../ffmpeg.js";

/** A pause between sentences sounds natural up to here. Longer ones are cut down to it. */
const PAUSE_SEC = 0.35;
/** What is left at each end. The scene adds its own gap. */
const EDGE_SEC = 0.05;
const QUIET = "-45dB";

/** The model stops for up to 1.5 s after a full stop: enough for the viewer to leave and for QA to fail. */
export function shortenPauses(wav: Buffer): Buffer {
  const start = `start_periods=1:start_threshold=${QUIET}:start_silence=${EDGE_SEC}`;
  const inside = `stop_periods=-1:stop_threshold=${QUIET}:stop_duration=${PAUSE_SEC}`;
  const trimStart = `silenceremove=${start}:detection=peak`;
  const filter = [
    trimStart,
    `silenceremove=${inside}:detection=peak`,
    "areverse",
    trimStart,
    "areverse",
  ].join(",");
  return ffmpegBytes(["-i", "-", "-af", filter, "-c:a", "pcm_s16le", "-bitexact", "-f", "wav", "-"], wav);
}
