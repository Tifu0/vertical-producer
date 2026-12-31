import type { VariantManifest } from "@vs/contracts";
import { createTranscriber } from "../transcribe.js";
import { type Line, speak, type Take } from "./engine.js";
import { shortenPauses } from "./pauses.js";
import { zonosCommand, zonosEngine } from "./zonos3.js";

type EngineName = NonNullable<VariantManifest["audio"]["tts"]>["engine"];

/** Rodrigo and Wyatt. Provisional: they sound robotic to Germán. */
export const VOICES = { es: "default_87250baa043e5bba", en: "default_34370fd91e3484ef" } as const;

/** The only place that maps the manifest's engine to its adapter. The models leave memory when done. */
export async function narrate(root: string, name: EngineName, lines: readonly Line[]): Promise<Take[]> {
  if (name !== "zonos3_mini") throw new Error(`voice engine ${name} is not installed`);
  const engine = zonosEngine(zonosCommand(root));
  const listener = createTranscriber(root);
  const tight = {
    // Part of the cache key: the voices from before still have their pauses.
    id: `${engine.id}+pauses`,
    synthesize: async (line: Line & { seed: number }) => shortenPauses(await engine.synthesize(line)),
  };
  try {
    const takes: Take[] = [];
    for (const line of lines)
      takes.push(await speak(root, line, tight, (wav, locale) => listener.transcribe(root, wav, locale)));
    return takes;
  } finally {
    await Promise.all([engine.close(), listener.close()]);
  }
}
