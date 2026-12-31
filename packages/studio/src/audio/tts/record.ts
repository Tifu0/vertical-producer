import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { safePath, workspaceDir } from "../../paths.js";
import type { Transcript } from "../transcribe.js";
import { shortenPauses } from "./pauses.js";

export type Recording = { wav: string; text: string; words: Transcript["words"] };

type CachedRecording = { text: string; words: Transcript["words"] };

function readCached(path: string): CachedRecording | null {
  if (!existsSync(path)) return null;
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as Partial<CachedRecording>;
    if (typeof parsed.text !== "string" || !Array.isArray(parsed.words)) return null;
    return { text: parsed.text, words: parsed.words };
  } catch {
    return null;
  }
}

/** Cleans a user-recorded WAV (trimming pauses >0.35 s) and caches its word timings. */
export async function importRecording(
  root: string,
  inputPath: string,
  locale: "es" | "en",
  transcribe: (root: string, audio: string, locale: "es" | "en") => Promise<Transcript>,
): Promise<Recording> {
  const source = safePath(root, inputPath);
  const raw = readFileSync(source);
  const sha = createHash("sha256").update(raw).digest("hex");
  const key = createHash("sha256")
    .update(JSON.stringify(["recorded+pauses", locale, sha]))
    .digest("hex");
  const cache = join(workspaceDir(root), "cache", "tts");
  const wav = join(cache, `${key}.wav`);
  const timings = join(cache, `${key}.json`);
  const cached = existsSync(wav) ? readCached(timings) : null;
  if (cached) return { wav, text: cached.text, words: cached.words };

  mkdirSync(cache, { recursive: true });
  const partial = join(cache, `${randomUUID()}.partial.wav`);
  try {
    writeFileSync(partial, shortenPauses(raw), { flush: true });
    const transcript = await transcribe(root, partial, locale);
    renameSync(partial, wav);
    // Written last so its presence marks a complete cleaned WAV + transcript pair.
    writeFileSync(timings, JSON.stringify({ text: transcript.text, words: transcript.words }), {
      flush: true,
    });
    return { wav, text: transcript.text, words: transcript.words };
  } finally {
    rmSync(partial, { force: true });
  }
}
