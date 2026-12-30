import type { VariantManifest } from "@vs/contracts";
import { transcribe } from "../transcribe.js";
import { type Line, speak, type Take } from "./engine.js";
import { zonosCommand, zonosEngine } from "./zonos3.js";

type EngineName = NonNullable<VariantManifest["audio"]["tts"]>["engine"];

/** The only place that maps the manifest's engine to its adapter. The model leaves memory when done. */
export async function narrate(root: string, name: EngineName, lines: readonly Line[]): Promise<Take[]> {
  if (name !== "zonos3_mini") throw new Error(`voice engine ${name} is not installed`);
  const engine = zonosEngine(zonosCommand(root));
  try {
    const takes: Take[] = [];
    for (const line of lines)
      takes.push(await speak(root, line, engine, (wav, locale) => transcribe(root, wav, locale)));
    return takes;
  } finally {
    await engine.close();
  }
}
