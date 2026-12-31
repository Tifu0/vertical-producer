import { createInterface } from "node:readline/promises";
import { approvalCode } from "./compare.js";

export type Ask = (question: string) => Promise<string>;

/** `null` where there is nobody to answer, such as an agent that runs commands without a terminal. */
function terminal(): Ask | null {
  if (!process.stdin.isTTY) return null;
  return async (question) => {
    const lines = createInterface({ input: process.stdin, output: process.stdout });
    try {
      return await lines.question(question);
    } finally {
      lines.close();
    }
  };
}

/**
 * Claude Code asks Germán by itself, through the `ask` rule of .claude/settings.json. Anywhere else he types the code
 * that he has seen next to the video.
 */
export async function confirmed(
  mp4Sha256: string,
  env: NodeJS.ProcessEnv = process.env,
  ask: Ask | null = terminal(),
): Promise<void> {
  if (env.CLAUDECODE === "1") return;
  if (!ask) throw new Error("Germán must run this command in a terminal and type the code of the video");
  const typed = await ask("Code of the video, from batch_compare.html: ");
  if (typed.trim().toLowerCase() !== approvalCode(mp4Sha256))
    throw new Error("that is not the code of this video: nothing has been done");
}
