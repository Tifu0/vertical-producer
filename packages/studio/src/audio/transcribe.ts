import { z } from "zod";
import { modelsDir, runPython } from "../python.js";

const Transcript = z.strictObject({
  text: z.string(),
  words: z.array(z.strictObject({ word: z.string(), start: z.number(), end: z.number() })),
  /** Stretches with a voice, whatever Whisper made of them. */
  voice: z.array(z.strictObject({ start: z.number(), end: z.number() })),
  /** Whether what was heard looks like real speech and not text invented over music or noise. */
  speech: z.boolean(),
});
export type Transcript = z.infer<typeof Transcript>;

/** The first run downloads the model to workspace/models. */
export async function transcribe(root: string, audio: string, locale: "es" | "en"): Promise<Transcript> {
  try {
    const args = [audio, "--lang", locale, "--models", modelsDir(root, "whisper")];
    return Transcript.parse(await runPython(root, "transcribe", args));
  } catch (error) {
    throw new Error(`could not transcribe: ${(error as Error).message}`);
  }
}
