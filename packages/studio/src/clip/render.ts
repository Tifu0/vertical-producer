import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ffmpeg } from "../ffmpeg.js";
import type { openSource } from "../ingest/index.js";
import { workspaceDir } from "../paths.js";
import { compileCaptions } from "../render/compile.js";
import { sceneKey } from "../render/scene-cache.js";
import { CAPTION_AREA, captureCaptions } from "./captions.js";
import { cutProblems, wordsBetween } from "./cut.js";
import { type ClipScene, layoutFilter } from "./layout.js";

type Opened = ReturnType<typeof openSource>;

const pictureOf = ({ source, faces }: Opened) => ({ ...source, faces });

/** What can be known to be wrong before spending minutes on rendering. */
export function clipProblems(scene: ClipScene, opened: Opened, fps: number): string[] {
  const { duration_sec } = opened.source;
  if (scene.out_sec > duration_sec) return [`out_sec ${scene.out_sec} is after the end, ${duration_sec}`];
  try {
    layoutFilter(scene, pictureOf(opened), fps);
  } catch (error) {
    return [(error as Error).message];
  }
  return cutProblems(opened.words, scene.in_sec, scene.out_sec);
}

/** Cuts, reframes and captions a section. Returns the silent picture and its original sound. */
export async function renderClip(
  root: string,
  scene: ClipScene,
  fps: number,
  opened: Opened,
): Promise<{ video: string; audio: string }> {
  const { file, sha256 } = opened.source;
  const words = wordsBetween(opened.words, scene.in_sec, scene.out_sec);
  const project = compileCaptions(root, scene, words);
  const { x, y } = CAPTION_AREA;
  const graph = `${layoutFilter(scene, pictureOf(opened), fps)};[1:v]fps=${fps},format=rgba[text];[v][text]overlay=${x}:${y}:format=auto,format=yuv420p[out]`;
  const key = createHash("sha256")
    .update(JSON.stringify([sha256, scene.in_sec, scene.out_sec, graph, sceneKey(project)]))
    .digest("hex");
  const cache = join(workspaceDir(root), "cache", "clips");
  const [video, audio] = [join(cache, `${key}.mp4`), join(cache, `${key}.wav`)];
  if (existsSync(video)) return { video, audio };

  const temporary = join(cache, randomUUID());
  try {
    mkdirSync(temporary, { recursive: true });
    const list = await captureCaptions(project, fps, scene.duration_sec, temporary);
    const section = ["-ss", String(scene.in_sec), "-t", String(scene.duration_sec), "-i", file];
    const frames = String(Math.round(scene.duration_sec * fps));
    const partial = join(temporary, "out.mp4");
    ffmpeg([
      ...["-y", ...section, "-f", "concat", "-safe", "0", "-i", list],
      ...["-filter_complex", graph, "-map", "[out]", "-an", "-frames:v", frames],
      // Nearly lossless and quick: the master compresses it again.
      ...["-c:v", "libx264", "-preset", "veryfast", "-crf", "12", partial],
    ]);
    ffmpeg(["-y", ...section, "-map", "0:a:0", "-af", "aresample=48000:async=1:first_pts=0", audio]);
    renameSync(partial, video);
  } finally {
    rmSync(temporary, { recursive: true, force: true, maxRetries: 5 });
  }
  return { video, audio };
}
