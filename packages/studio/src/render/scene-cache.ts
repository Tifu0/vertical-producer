import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { VariantManifest } from "@vs/contracts";
import type { Transcript } from "../audio/transcribe.js";
import { workspaceDir } from "../paths.js";
import { compileScene, type HyperframesScene, type ProjectFile, type StoryWalk } from "./compile.js";
import { HYPERFRAMES_VERSION, renderProject } from "./hyperframes.js";

/** Hash of everything that reaches the render. What does not change the picture, such as the voiceover, does not count. */
export function sceneKey(files: readonly ProjectFile[]): string {
  const hash = createHash("sha256").update(HYPERFRAMES_VERSION);
  for (const { name, data } of files) hash.update(`\0${name}\0${data.length}\0`).update(data);
  return hash.digest("hex");
}

export async function renderScene(
  root: string,
  scene: HyperframesScene,
  fps: number,
  words: Transcript["words"] = [],
  story?: VariantManifest["story"],
  walk?: StoryWalk,
): Promise<string> {
  const files = compileScene(root, scene, fps, words, story, walk);
  const output = join(workspaceDir(root), "cache", "scenes", `${sceneKey(files)}.mp4`);
  if (!existsSync(output)) await renderProject(files, output, scene.template === "story_3d");
  return output;
}
