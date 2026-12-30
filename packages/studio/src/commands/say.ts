import { relative } from "node:path";
import { parseArgs } from "node:util";
import { normalize } from "../audio/normalize/index.js";
import { narrate } from "../audio/tts/narrate.js";
import { withHeavyLock } from "../lock.js";

/** Rodrigo y Wyatt. Provisionales: a Germán le suenan robóticas. */
const VOICES = { es: "default_87250baa043e5bba", en: "default_34370fd91e3484ef" } as const;

/** `null` si los argumentos no son válidos. */
export function parseSay(args: readonly string[]) {
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { "dry-run": { type: "boolean", default: false }, lang: { type: "string", default: "es" } },
    });
    const [text] = positionals;
    if (!text || positionals.length > 1 || (values.lang !== "es" && values.lang !== "en")) return null;
    return { text, locale: values.lang as "es" | "en", dryRun: values["dry-run"] };
  } catch {
    return null;
  }
}

export async function say(
  { text, locale, dryRun }: NonNullable<ReturnType<typeof parseSay>>,
  root: string,
  print: (line: string) => void,
): Promise<number> {
  const spoken = normalize(text, locale);
  if (dryRun) {
    print(spoken);
    return 0;
  }
  const lines = [{ text: spoken, voiceId: VOICES[locale], locale }];
  const [take] = await withHeavyLock(root, () => narrate(root, "zonos3_mini", lines));
  if (!take) throw new Error("no se ha generado la locución");
  const wav = relative(root, take.wav).replaceAll("\\", "/");
  print(JSON.stringify({ text: spoken, wav, words: take.words }, null, 2));
  return 0;
}
