import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { checkLicenses, policy } from "../../../../scripts/license-rules.js";
import { ffmpeg, ffprobe } from "../ffmpeg.js";
import { loudnormFilter } from "../master/measure.js";
import { safePath, workspaceDir } from "../paths.js";
import type { Transcript } from "./transcribe.js";

export const MOODS = ["upbeat", "tech", "chill", "epic", "funny", "suspense"] as const;
const MIN_SECONDS = 20;
// Los generadores a veces terminan antes y rellenan con silencio.
const TRIM_END = "areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse";

const Track = z.object({
  license: z.string(),
  source: z.string(),
  sha256: z.string(),
  added: z.string(),
  mood: z.enum(MOODS),
  bpm: z.number(),
  duration_sec: z.number(),
});
type Track = z.infer<typeof Track>;
type Info = Pick<Track, "mood" | "bpm" | "source">;

/** Cada usuario tiene su propio banco, fuera de Git, con el mismo registro que assets/. */
export const BANK = "workspace/music/";
const registryPath = (root: string) => join(workspaceDir(root), "music", "licenses.json");
export const readBank = (root: string): Record<string, unknown> =>
  existsSync(registryPath(root)) ? JSON.parse(readFileSync(registryPath(root), "utf8")) : {};
const sha256 = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");

/** Prepara una pista generada y la registra. El usuario ya la ha escuchado: aquí solo se comprueba lo medible. */
export async function addTrack(
  root: string,
  input: string,
  info: Info,
  transcribe: (audio: string, locale: "es" | "en") => Promise<Transcript>,
): Promise<string> {
  const original = safePath(root, input);
  const temporary = join(workspaceDir(root), randomUUID());
  const [trimmed, encoded] = [`${temporary}.wav`, `${temporary}.m4a`];
  try {
    ffmpeg(["-y", "-i", original, "-map", "0:a:0", "-af", TRIM_END, trimmed]);
    const seconds = Number(JSON.parse(ffprobe(trimmed)).format.duration);
    if (!(seconds >= MIN_SECONDS))
      throw new Error(`${input} dura ${seconds.toFixed(1)} s sin el silencio; el mínimo es ${MIN_SECONDS}`);
    for (const locale of ["es", "en"] as const) {
      const heard = await transcribe(trimmed, locale);
      if (heard.speech) throw new Error(`${input} parece tener voz: «${heard.text}»`);
    }
    const audio = ["-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2"];
    // Sin fecha ni versión del codificador, el mismo audio da el mismo archivo y el mismo nombre.
    const stable = ["-map_metadata", "-1", "-fflags", "+bitexact", "-flags:a", "+bitexact"];
    ffmpeg(["-y", "-i", trimmed, "-af", loudnormFilter(trimmed), ...audio, ...stable, encoded]);

    const hash = sha256(encoded);
    const name = `music/${info.mood}-${info.bpm}-${hash.slice(0, 8)}.m4a`;
    mkdirSync(join(workspaceDir(root), "music"), { recursive: true });
    renameSync(encoded, join(workspaceDir(root), name));
    const entry: Track = {
      license: "MIT",
      source: info.source,
      sha256: hash,
      added: new Date().toISOString().slice(0, 10),
      mood: info.mood,
      bpm: info.bpm,
      duration_sec: Math.round(seconds * 10) / 10,
    };
    const registry = { ...readBank(root), [name]: entry };
    writeFileSync(registryPath(root), `${JSON.stringify(registry, null, 2)}\n`);
    return `workspace/${name}`;
  } finally {
    rmSync(trimmed, { force: true });
    rmSync(encoded, { force: true });
  }
}

/** Solo devuelve pistas con licencia admitida y cuyo archivo es el que se registró. */
export function listTracks(
  root: string,
  filter: { mood?: Track["mood"]; bpm?: readonly [min: number, max: number] },
): (Track & { path: string })[] {
  return Object.entries(readBank(root)).flatMap(([name, entry]) => {
    const file = safePath(root, `workspace/${name}`);
    const track = Track.safeParse(entry).data;
    if (!track || !existsSync(file)) return [];
    const input = { packages: [], lockedNames: [], sources: [], assets: { [name]: track } };
    if (checkLicenses({ ...input, assetFiles: { [name]: sha256(file) } }, policy).length > 0) return [];
    if (filter.mood && track.mood !== filter.mood) return [];
    if (filter.bpm && (track.bpm < filter.bpm[0] || track.bpm > filter.bpm[1])) return [];
    return [{ path: `workspace/${name}`, ...track }];
  });
}
