import { spawnSync } from "node:child_process";

function runTool(tool: "ffmpeg" | "ffprobe", args: readonly string[]) {
  const result = spawnSync(tool, args, { encoding: "utf8", maxBuffer: 64 * 1024 ** 2, windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${tool} failed: ${result.stderr.trim().split("\n").slice(-5).join("\n")}`);
  return result;
}

/** Runs FFmpeg and returns its log, which is where the filters write their measurements. */
export const ffmpeg = (args: readonly string[]): string =>
  runTool("ffmpeg", ["-hide_banner", "-nostdin", "-nostats", ...args]).stderr;

/** For small outputs that are read without a file in between, such as a frame. `input` is what `-i -` reads. */
export function ffmpegBytes(args: readonly string[], input?: Buffer): Buffer {
  const command = ["-v", "error", ...(input ? [] : ["-nostdin"]), ...args];
  const { error, status, stdout, stderr } = spawnSync("ffmpeg", command, {
    input,
    maxBuffer: 64 * 1024 ** 2,
    windowsHide: true,
  });
  if (error) throw error;
  if (status !== 0) throw new Error(`ffmpeg failed: ${stderr.toString().trim()}`);
  return stdout;
}

export const ffprobe = (file: string): string =>
  runTool("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", file]).stdout;

export const mediaDuration = (file: string): number => Number(JSON.parse(ffprobe(file)).format.duration);

export const ffmpegVersion = (): string =>
  runTool("ffmpeg", ["-version"]).stdout.split("\n")[0]?.trim() ?? "";
