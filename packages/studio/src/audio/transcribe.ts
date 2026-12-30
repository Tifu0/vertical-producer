import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { workspaceDir } from "../paths.js";

const Transcript = z.strictObject({
  text: z.string(),
  words: z.array(z.strictObject({ word: z.string(), start: z.number(), end: z.number() })),
  /** Whether what was heard looks like real speech and not text invented over music or noise. */
  speech: z.boolean(),
});
export type Transcript = z.infer<typeof Transcript>;

/** The first run downloads the model to workspace/models. */
export async function transcribe(root: string, audio: string, locale: "es" | "en"): Promise<Transcript> {
  const models = join(workspaceDir(root), "models", "whisper");
  const module = ["-m", "vs_media.transcribe", audio, "--lang", locale, "--models", models];
  try {
    const { stdout } = await promisify(execFile)("uv", ["run", "--locked", "--no-dev", "python", ...module], {
      cwd: root,
      env: { ...process.env, PYTHONPATH: join(root, "python") },
      maxBuffer: 16 * 1024 ** 2,
      windowsHide: true,
    });
    return Transcript.parse(JSON.parse(stdout));
  } catch (error) {
    const { stderr, message } = error as { stderr?: string; message: string };
    throw new Error(`could not transcribe: ${stderr?.trim().split("\n").at(-1) || message}`);
  }
}
