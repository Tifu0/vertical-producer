import type { VariantManifest } from "@vs/contracts";
import { transcribe } from "../transcribe.js";
import { type Line, speak, type Take } from "./engine.js";
import { zonosCommand, zonosEngine } from "./zonos3.js";

type EngineName = NonNullable<VariantManifest["audio"]["tts"]>["engine"];

/** Único sitio que relaciona el motor del manifiesto con su adaptador. El modelo se descarga de memoria al acabar. */
export async function narrate(root: string, name: EngineName, lines: readonly Line[]): Promise<Take[]> {
  if (name !== "zonos3_mini") throw new Error(`el motor de voz ${name} no está instalado`);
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
