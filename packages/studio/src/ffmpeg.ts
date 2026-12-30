import { spawnSync } from "node:child_process";

/** Ejecuta FFmpeg y devuelve su registro, que es donde los filtros escriben las medidas. */
export function ffmpeg(args: readonly string[]): string {
  const result = spawnSync("ffmpeg", ["-hide_banner", "-nostdin", "-nostats", ...args], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 ** 2,
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`FFmpeg ha fallado: ${result.stderr.trim().split("\n").slice(-5).join("\n")}`);
  return result.stderr;
}
