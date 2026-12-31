import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { createInterface } from "node:readline";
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

const Reply = z.discriminatedUnion("ok", [
  z.strictObject({ ok: z.literal(true), result: Transcript }),
  z.strictObject({ ok: z.literal(false), error: z.string() }),
]);

/** The first run downloads the model to workspace/models. */
export async function transcribe(root: string, audio: string, locale: "es" | "en"): Promise<Transcript> {
  try {
    const args = [audio, "--lang", locale, "--models", modelsDir(root, "whisper")];
    return Transcript.parse(await runPython(root, "transcribe", args));
  } catch (error) {
    throw new Error(`could not transcribe: ${(error as Error).message}`);
  }
}

/** Keeps Whisper loaded in one Python worker across multiple lines or chunks. */
export function createTranscriber(root: string) {
  let child: ChildProcessWithoutNullStreams | null = null;
  let lines: AsyncIterator<string> | null = null;
  let stderr = "";
  let queue: Promise<unknown> = Promise.resolve();

  const start = () => {
    if (child) return;
    const args = [
      ...["run", "--locked", "--no-dev", "python", "-m", "vs_media.transcribe"],
      ...["--models", modelsDir(root, "whisper"), "--serve"],
    ];
    child = spawn("uv", args, {
      cwd: root,
      env: { ...process.env, PYTHONPATH: join(root, "python") },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    child.stderr.on("data", (chunk) => {
      stderr = `${stderr}${chunk}`.slice(-2000);
    });
    lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  };

  const ask = async (_root: string, audio: string, locale: "es" | "en"): Promise<Transcript> => {
    start();
    if (!child || !lines) throw new Error("transcriber failed to start");
    child.stdin.write(`${JSON.stringify({ audio, lang: locale })}\n`);
    const next = await lines.next();
    if (next.done) throw new Error(stderr.trim().split("\n").at(-1) || "transcriber exited unexpectedly");
    const parsed = Reply.parse(JSON.parse(next.value));
    if (!parsed.ok) throw new Error(parsed.error);
    return parsed.result;
  };

  return {
    transcribe: (_root: string, audio: string, locale: "es" | "en"): Promise<Transcript> => {
      const run = queue.then(() => ask(_root, audio, locale));
      queue = run.catch(() => undefined);
      return run.catch((error: Error) => {
        throw new Error(`could not transcribe: ${error.message}`);
      });
    },
    close: async () => {
      const current = child;
      child = null;
      lines = null;
      if (!current) return;
      current.stdin.end();
      if (current.exitCode === null) await once(current, "close").catch(() => undefined);
    },
  };
}
