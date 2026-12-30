import { parseArgs } from "node:util";
import { transcribe } from "../audio/transcribe.js";
import { addTrack, listTracks, MOODS } from "../audio/vault.js";
import { withHeavyLock } from "../lock.js";

/** What generated the bank. When the model changes, earlier tracks keep their own. */
const GENERATOR = "ACE-Step 1.5 turbo Q8 with acestep.cpp dea01b4";

/** `null` if the arguments are not valid. */
export function parseVault(args: readonly string[]) {
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { mood: { type: "string" }, bpm: { type: "string" } },
    });
    const [action, file, ...rest] = positionals;
    const mood = MOODS.find((m) => m === values.mood);
    const tempo = /^(\d{2,3})(?:-(\d{2,3}))?$/.exec(values.bpm ?? "");
    if (rest.length > 0 || (values.mood && !mood) || (values.bpm && !tempo)) return null;
    const bpm = tempo ? ([Number(tempo[1]), Number(tempo[2] ?? tempo[1])] as const) : undefined;
    if (action === "list" && !file) return { action, mood, bpm } as const;
    if (action === "add" && file && mood && bpm && !tempo?.[2])
      return { action, file, mood, bpm: bpm[0] } as const;
    return null;
  } catch {
    return null;
  }
}

export async function vault(
  options: NonNullable<ReturnType<typeof parseVault>>,
  root: string,
  print: (line: string) => void,
): Promise<number> {
  if (options.action === "list") {
    print(JSON.stringify(listTracks(root, options), null, 2));
    return 0;
  }
  const { file, mood, bpm } = options;
  const path = await withHeavyLock(root, () =>
    addTrack(root, file, { mood, bpm, source: GENERATOR }, (audio, locale) =>
      transcribe(root, audio, locale),
    ),
  );
  print(path);
  return 0;
}
