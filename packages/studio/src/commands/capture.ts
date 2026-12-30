import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { CampaignBrief, CaptureFlow } from "@vs/contracts";
import { captureFlow } from "../campaign/capture.js";

/** `null` if the arguments are not valid. */
export function parseCapture(args: readonly string[]) {
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { brief: { type: "string" } },
    });
    const [flow] = positionals;
    return flow && values.brief && positionals.length === 1 ? { flow, brief: values.brief } : null;
  } catch {
    return null;
  }
}

export async function capture(
  options: NonNullable<ReturnType<typeof parseCapture>>,
  root: string,
  print: (line: string) => void,
): Promise<number> {
  const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
  const flow = CaptureFlow.parse(readJson(options.flow));
  const result = await captureFlow(root, flow, CampaignBrief.parse(readJson(options.brief)));
  print(`workspace/captures/${flow.flow_id}/capture.json: ${flow.steps.length} steps in light and dark`);
  if (result.same_in_dark) print("warn  the app looks the same in light and dark");
  for (const origin of result.blocked_origins)
    print(`warn  ${origin} was blocked; add it to capture_origins if the app needs it`);
  return 0;
}
