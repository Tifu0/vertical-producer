import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { CampaignBrief } from "@vs/contracts";
import { withHeavyLock } from "../lock.js";
import { readManifest } from "../qa/content.js";
import { qualityReport } from "../qa/index.js";

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

/** `null` si los argumentos no son válidos. */
export function parseQa(args: readonly string[]) {
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { manifest: { type: "string" }, brief: { type: "string" } },
    });
    const [mp4] = positionals;
    if (!mp4 || !values.manifest || positionals.length > 1) return null;
    return { mp4, manifest: values.manifest, brief: values.brief };
  } catch {
    return null;
  }
}

export async function qa(
  options: NonNullable<ReturnType<typeof parseQa>>,
  root: string,
  print: (line: string) => void,
): Promise<number> {
  const manifest = readManifest(readJson(options.manifest));
  const brief = options.brief ? CampaignBrief.parse(readJson(options.brief)) : null;
  const report = await withHeavyLock(root, () => qualityReport(root, options.mp4, manifest, brief));
  print(JSON.stringify(report, null, 2));
  return report.verdict === "pass" ? 0 : 1;
}
