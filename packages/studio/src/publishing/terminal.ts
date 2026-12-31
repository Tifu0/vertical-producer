import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";

/** Asks for something that must not be seen, and that must not reach the agent: it only works in a terminal. */
export async function askSecret(question: string): Promise<string> {
  if (!process.stdin.isTTY) throw new Error("Germán must run this command himself, in a terminal");
  let muted = false;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!muted) process.stdout.write(chunk);
      done();
    },
  });
  const lines = createInterface({ input: process.stdin, output, terminal: true });
  try {
    const answer = lines.question(`${question}: `);
    muted = true;
    const text = (await answer).trim();
    process.stdout.write("\n");
    if (!text) throw new Error("nothing was typed");
    return text;
  } finally {
    lines.close();
  }
}
