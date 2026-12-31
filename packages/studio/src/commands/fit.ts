import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { VariantManifest } from "@vs/contracts";
import { fitToVoice } from "../audio/tts/fit.js";
import { narrate } from "../audio/tts/narrate.js";
import { withHeavyLock } from "../lock.js";

export function parseFit(args: readonly string[]) {
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { write: { type: "boolean", default: false } },
    });
    const [manifest] = positionals;
    return manifest && positionals.length === 1 ? { manifest, write: values.write } : null;
  } catch {
    return null;
  }
}

export async function fitManifest(
  root: string,
  options: NonNullable<ReturnType<typeof parseFit>>,
  voice: typeof narrate,
  print: (line: string) => void,
): Promise<void> {
  const manifest = VariantManifest.parse(JSON.parse(readFileSync(options.manifest, "utf8")));
  const fitted = await fitToVoice(root, manifest, voice);
  const text = `${JSON.stringify(fitted, null, 2)}\n`;
  if (options.write) {
    writeFileSync(`${options.manifest}.part`, text);
    renameSync(`${options.manifest}.part`, options.manifest);
    print(`${options.manifest}: duration_sec fitted to voice`);
    return;
  }
  print(text.trimEnd());
}

export async function fitCommand(
  options: NonNullable<ReturnType<typeof parseFit>>,
  root: string,
  print: (line: string) => void,
): Promise<number> {
  await withHeavyLock(root, () => fitManifest(root, options, narrate, print));
  return 0;
}
