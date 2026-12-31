import type { VariantManifest } from "@vs/contracts";
import type { Transcript } from "../audio/transcribe.js";
import { longestStill } from "../clip/edits.js";
import { storedSource } from "../ingest/index.js";
import { beatTimes } from "../render/compile.js";
import { type Check, check } from "./check.js";

const MAX_STILL_SEC = 4;

/** Clips and stories: the other templates move all the time. A warning, because a strong sentence can deserve a still picture. */
export function paceCheck(
  root: string,
  manifest: VariantManifest,
  sceneWords?: Readonly<Record<string, Transcript["words"]>>,
): Check {
  let start = 0;
  let longest = { length: 0, at: 0 };
  for (const scene of manifest.scenes) {
    if (scene.renderer === "clip") {
      const { shots } = storedSource(root, scene.source_sha256);
      const { length, at } = longestStill(scene, shots, manifest.canvas.fps);
      if (length > longest.length) longest = { length, at: start + at };
    } else if (scene.shot) {
      const changes = [
        0,
        ...beatTimes(scene, sceneWords?.[scene.id] ?? []).map((beat) => beat.at),
        scene.duration_sec,
      ];
      changes.forEach((at, i) => {
        const length = Math.round(((changes[i + 1] ?? at) - at) * 100) / 100;
        if (length > longest.length) longest = { length, at: start + at };
      });
    }
    start += scene.duration_sec;
  }
  const late = longest.length > MAX_STILL_SEC;
  const found = check("visual_pace", true, {
    measured: longest.length,
    expected: `a visual change every ${MAX_STILL_SEC} s`,
    at: late ? longest.at : null,
  });
  return late ? { ...found, status: "warn" } : found;
}
