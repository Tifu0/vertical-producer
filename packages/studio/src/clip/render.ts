import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ffmpeg } from "../ffmpeg.js";
import type { openSource } from "../ingest/index.js";
import { workspaceDir } from "../paths.js";
import { compileCaptions, compileInsert } from "../render/compile.js";
import { sceneKey } from "../render/scene-cache.js";
import { CAPTION_AREA, FRAME, photograph } from "./captions.js";
import { cutProblems, wordsBetween } from "./cut.js";
import { insertTimes, kept, keptSeconds, popupTimes, TITLE_SEC } from "./edits.js";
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
  const early = scene.hook_title && popupTimes(scene, fps).find((p) => p.start < TITLE_SEC);
  if (early) return [`popups: the title is in their place until second ${TITLE_SEC}`];
  const inner = scene.cuts.flatMap((c, i) => [
    [`cuts.${i}.from_sec`, c.from_sec] as const,
    [`cuts.${i}.to_sec`, c.to_sec] as const,
  ]);
  const edges = { in_sec: scene.in_sec, out_sec: scene.out_sec, ...Object.fromEntries(inner) };
  return cutProblems(opened.words, edges);
}

/** So short that it is not heard: it only avoids a click at each join. */
const JOIN_FADE_SEC = 0.01;

/** An insert comes in from below in this many frames. */
const SLIDE_FRAMES = 6;

/** Behind a figure or some bars, the video goes on out of focus. An image brings its own background. */
const BEHIND = "gblur=sigma=36,colorlevels=romax=0.42:gomax=0.42:bomax=0.42";

/** The same stretches out of the picture and of the sound. */
function removePauses(scene: ClipScene, fps: number): { picture: string; sound: string } {
  const stretches = kept(scene, fps);
  const frames = stretches.map(
    ({ start, end }) => `between(n,${Math.round(start * fps)},${Math.round(end * fps) - 1})`,
  );
  const inputs = stretches.map((_, i) => `[a${i}]`).join("");
  const pieces = stretches.map(({ start, end }, i) => {
    const fades = `afade=t=in:d=${JOIN_FADE_SEC},afade=t=out:st=${end - start - JOIN_FADE_SEC}:d=${JOIN_FADE_SEC}`;
    return `[a${i}]atrim=${start}:${end},asetpts=PTS-STARTPTS,${fades}[b${i}]`;
  });
  const outputs = stretches.map((_, i) => `[b${i}]`).join("");
  return {
    picture: `select='${frames.join("+")}',setpts=N/(${fps}*TB)`,
    sound: `[0:a:0]aresample=48000:async=1:first_pts=0,asplit=${stretches.length}${inputs};${pieces.join(";")};${outputs}concat=n=${stretches.length}:v=0:a=1[sound]`,
  };
}

/** Cuts, reframes and captions a section. Returns the silent picture and its original sound. */
export async function renderClip(
  root: string,
  scene: ClipScene,
  fps: number,
  opened: Opened,
): Promise<{ video: string; audio: string }> {
  const { file, sha256 } = opened.source;
  const words = wordsBetween(opened.words, scene, fps);
  const duration = keptSeconds(scene, fps);
  const { picture, sound } = removePauses(scene, fps);
  const project = compileCaptions(root, scene, words, fps);
  const { x, y } = CAPTION_AREA;
  const inserts = insertTimes(scene, fps).map(({ insert, first, frames }) => ({
    ...{ insert, first, frames, project: compileInsert(root, insert, frames / fps) },
  }));
  // Over the picture and under the captions.
  const covers = inserts.map(({ insert, first, frames }, i) => {
    const slide = `y='H*pow(max(0,1-(n-${first}+1)/${SLIDE_FRAMES}),3)':eof_action=pass`;
    const shown = `trim=start_frame=${first}:end_frame=${first + frames}`;
    const back = `[c${i}]split[k${i}][l${i}];[l${i}]${shown},${BEHIND}[m${i}];[k${i}][m${i}]overlay=${slide}[n${i}]`;
    const [under, behind] = insert.kind === "image" ? [`c${i}`, []] : [`n${i}`, [back]];
    return [
      ...behind,
      `[${i + 2}:v]fps=${fps},format=rgba,setpts=PTS+${first}/${fps}/TB[i${i}]`,
      `[${under}][i${i}]overlay=${slide}[c${i + 1}]`,
    ].join(";");
  });
  const base = [`${layoutFilter(scene, pictureOf(opened), fps)};[v]${picture}[c0]`, ...covers].join(";");
  const graph = `${base};[1:v]fps=${fps},format=rgba[text];[c${inserts.length}][text]overlay=${x}:${y}:format=auto,format=yuv420p[out]`;
  const key = createHash("sha256")
    .update(
      JSON.stringify([
        sha256,
        scene.in_sec,
        scene.out_sec,
        graph,
        sound,
        sceneKey(project),
        inserts.map((i) => sceneKey(i.project)),
      ]),
    )
    .digest("hex");
  const cache = join(workspaceDir(root), "cache", "clips");
  const [video, audio] = [join(cache, `${key}.mp4`), join(cache, `${key}.wav`)];
  if (existsSync(video)) return { video, audio };

  const temporary = join(cache, randomUUID());
  try {
    mkdirSync(temporary, { recursive: true });
    const lists = [await photograph(project, fps, duration, temporary, CAPTION_AREA)];
    for (const [i, { insert, frames, project }] of inserts.entries()) {
      const area = insert.kind === "image" ? undefined : FRAME;
      lists.push(await photograph(project, fps, frames / fps, join(temporary, `insert-${i}`), area));
    }
    const section = ["-ss", String(scene.in_sec), "-t", String(scene.out_sec - scene.in_sec), "-i", file];
    const frames = String(Math.round(duration * fps));
    const partial = join(temporary, "out.mp4");
    ffmpeg([
      ...["-y", ...section, ...lists.flatMap((list) => ["-f", "concat", "-safe", "0", "-i", list])],
      ...["-filter_complex", graph, "-map", "[out]", "-an", "-frames:v", frames],
      // Nearly lossless and quick: the master compresses it again.
      ...["-c:v", "libx264", "-preset", "veryfast", "-crf", "12", partial],
    ]);
    ffmpeg(["-y", ...section, "-filter_complex", sound, "-map", "[sound]", audio]);
    renameSync(partial, video);
  } finally {
    rmSync(temporary, { recursive: true, force: true, maxRetries: 5 });
  }
  return { video, audio };
}
