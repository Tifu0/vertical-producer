import type { VariantManifest } from "@vs/contracts";
import { transcribe } from "../transcribe.js";
import { type Line, speak, type Take } from "./engine.js";
import { shortenPauses } from "./pauses.js";
import { zonosCommand, zonosEngine } from "./zonos3.js";

type EngineName = NonNullable<VariantManifest["audio"]["tts"]>["engine"];

/** The only place that maps the manifest's engine to its adapter. The model leaves memory when done. */
export async function narrate(root: string, name: EngineName, lines: readonly Line[]): Promise<Take[]> {
  if (name !== "zonos3_mini") throw new Error(`voice engine ${name} is not installed`);
  const engine = zonosEngine(zonosCommand(root));
  const tight = {
    // Part of the cache key: the voices from before still have their pauses.
    id: `${engine.id}+pauses`,
    synthesize: async (line: Line & { seed: number }) => shortenPauses(await engine.synthesize(line)),
  };
  try {
    const takes: Take[] = [];
    for (const line of lines)
      takes.push(await speak(root, line, tight, (wav, locale) => transcribe(root, wav, locale)));
    return takes;
  } finally {
    await engine.close();
  }
}
