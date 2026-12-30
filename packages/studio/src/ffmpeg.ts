import { spawnSync } from "node:child_process";

function runTool(tool: "ffmpeg" | "ffprobe", args: readonly string[]) {
  const result = spawnSync(tool, args, { encoding: "utf8", maxBuffer: 64 * 1024 ** 2, windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${tool} ha fallado: ${result.stderr.trim().split("\n").slice(-5).join("\n")}`);
  return result;
}

/** Ejecuta FFmpeg y devuelve su registro, que es donde los filtros escriben las medidas. */
export const ffmpeg = (args: readonly string[]): string =>
  runTool("ffmpeg", ["-hide_banner", "-nostdin", "-nostats", ...args]).stderr;

export const ffprobe = (file: string): string =>
  runTool("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", file]).stdout;

export const mediaDuration = (file: string): number => Number(JSON.parse(ffprobe(file)).format.duration);

export const ffmpegVersion = (): string =>
  runTool("ffmpeg", ["-version"]).stdout.split("\n")[0]?.trim() ?? "";
