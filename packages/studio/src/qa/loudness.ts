import { measureLoudness } from "../master/measure.js";
import { type Check, check } from "./check.js";

/** Total silence measures -Infinity, which JSON cannot represent. */
const measured = (value: number) => (Number.isFinite(value) ? value : String(value));

export function loudnessChecks(file: string): Check[] {
  const { lufs, truePeak } = measureLoudness(file);
  return [
    check("loudness", Math.abs(lufs + 16) <= 1, { measured: measured(lufs), expected: "-16 ± 1 LUFS" }),
    check("true_peak", truePeak <= -1, { measured: measured(truePeak), expected: "≤ -1 dBTP" }),
  ];
}
