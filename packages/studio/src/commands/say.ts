import { relative } from "node:path";
import { parseArgs } from "node:util";
import { normalize } from "../audio/normalize/index.js";
import { createTranscriber } from "../audio/transcribe.js";
import { narrate, VOICES } from "../audio/tts/narrate.js";
import { importRecording } from "../audio/tts/record.js";
import { withHeavyLock } from "../lock.js";

/** `null` if the arguments are not valid. */
export function parseSay(args: readonly string[]) {
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        "dry-run": { type: "boolean", default: false },
        from: { type: "string" },
        lang: { type: "string", default: "es" },
      },
    });
    if (values.lang !== "es" && values.lang !== "en") return null;
    const locale = values.lang as "es" | "en";
    if (values.from !== undefined) {
      if (!values.from || values["dry-run"] || positionals.length > 0) return null;
      return { from: values.from, text: undefined, locale, dryRun: false };
    }
    const [text] = positionals;
    if (!text || positionals.length > 1) return null;
    return { from: undefined, text, locale, dryRun: values["dry-run"] };
  } catch {
    return null;
  }
}

export async function say(
  { from, text, locale, dryRun }: NonNullable<ReturnType<typeof parseSay>>,
  root: string,
  print: (line: string) => void,
): Promise<number> {
  if (from !== undefined) {
    const take = await withHeavyLock(root, async () => {
      const listener = createTranscriber(root);
      try {
        return await importRecording(root, from, locale, listener.transcribe);
      } finally {
        await listener.close();
      }
    });
    const wav = relative(root, take.wav).replaceAll("\\", "/");
    print(JSON.stringify({ text: take.text, wav, words: take.words }, null, 2));
    return 0;
  }
  const spoken = normalize(text, locale);
  if (dryRun) {
    print(spoken);
    return 0;
  }
  const lines = [{ text: spoken, voiceId: VOICES[locale], locale }];
  const [take] = await withHeavyLock(root, () => narrate(root, "zonos3_mini", lines));
  if (!take) throw new Error("the voiceover was not generated");
  const wav = relative(root, take.wav).replaceAll("\\", "/");
  print(JSON.stringify({ text: spoken, wav, words: take.words }, null, 2));
  return 0;
}
