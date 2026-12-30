import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { CampaignBrief, type QAReport, VariantManifest, voiceOf } from "@vs/contracts";
import { narrate } from "../audio/tts/narrate.js";
import { editSounds } from "../clip/edits.js";
import { clipProblems, renderClip } from "../clip/render.js";
import { mediaDuration } from "../ffmpeg.js";
import { openSource } from "../ingest/index.js";
import { withHeavyLock } from "../lock.js";
import { encodeMaster } from "../master/encode.js";
import { type Cue, mixScenes } from "../master/mix.js";
import { safePath } from "../paths.js";
import { contentChecks, readManifest } from "../qa/content.js";
import { qualityReport } from "../qa/index.js";
import { gestureSounds } from "../render/compile.js";
import { renderScene } from "../render/scene-cache.js";
import { repeatedPlot } from "../story/plots.js";

/** Minimum gap after the last word, so the cut does not clip it. */
const TAIL_SEC = 0.15;

/** Whatever would fail QA without looking at the video is checked before spending minutes on rendering. */
function preflight(root: string, manifest: VariantManifest, brief: CampaignBrief | null): void {
  const failed = contentChecks(root, manifest, brief).filter((c) => c.status === "fail");
  if (failed.length > 0) throw new Error(failed.map((c) => `${c.id}: ${c.measured}`).join("\n"));
  const repeated = repeatedPlot(root, manifest);
  if (repeated) throw new Error(`the story repeats the premise and the ending of ${repeated}`);
}

/** From the manifest to the master with its QA report. */
export async function renderVariant(
  root: string,
  raw: unknown,
  brief: CampaignBrief | null,
  voice: typeof narrate,
): Promise<{ mp4: string; report: QAReport }> {
  const draft = readManifest(raw);
  preflight(root, draft, brief);
  const manifest = VariantManifest.parse(draft);
  const { fps } = manifest.canvas;
  const { tts, music_track, music_ducking } = manifest.audio;

  const clips = new Map(
    manifest.scenes.flatMap((scene) =>
      scene.renderer === "clip" ? [[scene.id, openSource(root, scene.source_sha256)] as const] : [],
    ),
  );
  const badCuts = manifest.scenes.flatMap((scene) => {
    const opened = clips.get(scene.id);
    return scene.renderer === "clip" && opened
      ? clipProblems(scene, opened, fps).map((problem) => `${scene.id}: ${problem}`)
      : [];
  });
  if (badCuts.length > 0) throw new Error(badCuts.join("\n"));

  const narrated = manifest.scenes.filter((scene) => scene.renderer === "hyperframes");
  if (narrated.length > 0 && !tts) throw new Error("audio.tts is missing the voice");
  const lines = narrated.map((s) => ({
    text: s.tts_spoken_text,
    voiceId: voiceOf(manifest, s),
    locale: manifest.locale,
  }));
  const takes = tts && lines.length > 0 ? await voice(root, tts.engine, lines) : [];
  const spoken = new Map(
    takes.map((take, i) => [narrated[i]?.id, { ...take, duration: mediaDuration(take.wav) }]),
  );
  // The manifest holds the approved duration: it is fixed there, never stretched silently.
  const tooLong = narrated.flatMap((scene) => {
    const needed = (spoken.get(scene.id)?.duration ?? 0) + TAIL_SEC;
    return needed > scene.duration_sec
      ? [`${scene.id}: the narration needs duration_sec ≥ ${(Math.ceil(needed * 10) / 10).toFixed(1)}`]
      : [];
  });
  if (tooLong.length > 0) throw new Error(tooLong.join("\n"));

  const videos: string[] = [];
  const voices: Cue[] = [];
  const sfx: { file: string; at: number; gainDb: number }[] = [];
  let at = 0;
  const addSounds = (sounds: readonly { asset: string; at: number; gainDb: number }[]) => {
    for (const { asset, at: offset, gainDb } of sounds)
      sfx.push({ file: safePath(root, asset), at: at + offset, gainDb });
  };
  for (const scene of manifest.scenes) {
    const opened = clips.get(scene.id);
    const take = spoken.get(scene.id);
    if (scene.renderer === "clip" && opened) {
      const { video, audio } = await renderClip(root, scene, fps, opened);
      videos.push(video);
      voices.push({ file: audio, at, duration: mediaDuration(audio) });
      addSounds(editSounds(scene, fps));
    } else if (scene.renderer === "hyperframes" && take) {
      videos.push(await renderScene(root, scene, fps, take.words, manifest.story));
      voices.push({ file: take.wav, at, duration: take.duration });
      addSounds(gestureSounds(scene, take.words));
    } else throw new Error(`${scene.id}: its sound is missing`);
    addSounds(scene.sfx.map((cue) => ({ asset: cue.asset, at: cue.offset_sec, gainDb: cue.gain_db })));
    // Scenes last whole frames: adding up duration_sec would accumulate drift.
    at += mediaDuration(videos.at(-1) ?? "");
  }

  const folder = `workspace/renders/${manifest.variant_id}/v${manifest.version}`;
  mkdirSync(safePath(root, folder), { recursive: true });
  const mix = join(safePath(root, folder), "mix.mkv");
  const mp4 = `${folder}/master.mp4`;
  const music = music_track ? { file: safePath(root, music_track), ducking: music_ducking } : null;
  try {
    mixScenes({ videos, duration: at, voices, music, sfx }, mix);
    encodeMaster(mix, safePath(root, mp4));
  } finally {
    for (const file of [mix, `${mix}.txt`]) rmSync(file, { force: true });
  }
  const report = await qualityReport(root, mp4, manifest, brief);
  writeFileSync(safePath(root, `${folder}/qa.json`), JSON.stringify(report, null, 2));
  return { mp4, report };
}

/** `null` if the arguments are not valid. */
export function parseRender(args: readonly string[]) {
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { brief: { type: "string" } },
    });
    const [manifest] = positionals;
    return manifest && positionals.length === 1 ? { manifest, brief: values.brief } : null;
  } catch {
    return null;
  }
}

export async function render(
  options: NonNullable<ReturnType<typeof parseRender>>,
  root: string,
  print: (line: string) => void,
): Promise<number> {
  const started = Date.now();
  const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
  const brief = options.brief ? CampaignBrief.parse(readJson(options.brief)) : null;
  const { mp4, report } = await withHeavyLock(root, () =>
    renderVariant(root, readJson(options.manifest), brief, narrate),
  );
  for (const c of report.checks.filter((c) => c.status !== "pass"))
    print(`${c.status.padEnd(5)} ${c.id}: ${c.measured} (expected ${c.expected})`);
  const passed = report.checks.filter((c) => c.status === "pass").length;
  print(
    `${mp4}: ${passed} of ${report.checks.length} checks, ${Math.round((Date.now() - started) / 1000)} s`,
  );
  return report.verdict === "pass" ? 0 : 1;
}
