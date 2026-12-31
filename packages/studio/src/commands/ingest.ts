import { parseArgs } from "node:util";
import { Locale, Rights } from "@vs/contracts";
import { createTranscriber } from "../audio/transcribe.js";
import { download } from "../ingest/download.js";
import { detectFaces } from "../ingest/faces.js";
import { type IngestOptions, ingest as run } from "../ingest/index.js";
import { withHeavyLock } from "../lock.js";

/** `null` if the arguments are not valid. Without `--rights` there is no ingest. */
export function parseIngest(args: readonly string[]): IngestOptions | null {
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { rights: { type: "string" }, note: { type: "string" }, lang: { type: "string" } },
    });
    const [ref] = positionals;
    const rights = Rights.safeParse(values.rights);
    const locale = Locale.safeParse(values.lang ?? "es");
    if (!ref || positionals.length > 1 || !rights.success || !locale.success) return null;
    return { ref, rights: rights.data, rightsNote: values.note ?? null, locale: locale.data };
  } catch {
    return null;
  }
}

export async function ingest(
  options: IngestOptions,
  root: string,
  print: (line: string) => void,
): Promise<number> {
  const started = Date.now();
  const listener = createTranscriber(root);
  const source = await withHeavyLock(root, () =>
    run(root, options, { transcribe: listener.transcribe, detectFaces, download }).finally(() =>
      listener.close(),
    ),
  );
  print(`workspace/sources/${source.sha256}`);
  print(
    `${Math.round(source.duration_sec)} s of video, ${source.shots.length + 1} shots, ` +
      `ingested in ${Math.round((Date.now() - started) / 1000)} s`,
  );
  return 0;
}
