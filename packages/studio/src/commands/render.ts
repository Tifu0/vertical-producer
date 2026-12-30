import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { CampaignBrief, type QAReport, VariantManifest } from "@vs/contracts";
import { narrate } from "../audio/tts/narrate.js";
import { mediaDuration } from "../ffmpeg.js";
import { withHeavyLock } from "../lock.js";
import { encodeMaster } from "../master/encode.js";
import { type Cue, mixScenes } from "../master/mix.js";
import { safePath } from "../paths.js";
import { contentChecks, readManifest } from "../qa/content.js";
import { qualityReport } from "../qa/index.js";
import type { HyperframesScene } from "../render/compile.js";
import { renderScene } from "../render/scene-cache.js";

/** Minimum gap after the last word, so the cut does not clip it. */
const TAIL_SEC = 0.15;

function hyperframesScenes(manifest: VariantManifest): HyperframesScene[] {
  return manifest.scenes.map((scene) => {
    if (scene.renderer !== "hyperframes") throw new Error(`${scene.id}: clip scenes arrive with S2-05`);
    return scene;
  });
}

/** Whatever would fail QA without looking at the video is checked before spending minutes on rendering. */
function preflight(root: string, manifest: VariantManifest, brief: CampaignBrief | null): void {
  const failed = contentChecks(root, manifest, brief).filter((c) => c.status === "fail");
  if (failed.length > 0) throw new Error(failed.map((c) => `${c.id}: ${c.measured}`).join("\n"));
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
  const scenes = hyperframesScenes(manifest);
  const { tts, music_track, music_ducking } = manifest.audio;
  if (!tts) throw new Error("audio.tts is missing the voice");

  const lines = scenes.map((s) => ({
    text: s.tts_spoken_text,
    voiceId: tts.voice_id,
    locale: manifest.locale,
  }));
  const spoken = (await voice(root, tts.engine, lines)).map((take) => ({
    ...take,
    duration: mediaDuration(take.wav),
  }));
  // The manifest holds the approved duration: it is fixed there, never stretched silently.
  const tooLong = scenes.flatMap((scene, i) => {
    const needed = (spoken[i]?.duration ?? 0) + TAIL_SEC;
    return needed > scene.duration_sec
      ? [`${scene.id}: the narration needs duration_sec ≥ ${(Math.ceil(needed * 10) / 10).toFixed(1)}`]
      : [];
  });
  if (tooLong.length > 0) throw new Error(tooLong.join("\n"));

  const videos: string[] = [];
  const voices: Cue[] = [];
  const sfx: { file: string; at: number; gainDb: number }[] = [];
  let at = 0;
  for (const [i, scene] of scenes.entries()) {
    const take = spoken[i];
    if (!take) throw new Error(`${scene.id}: its narration is missing`);
    const video = await renderScene(root, scene, manifest.canvas.fps, take.words);
    videos.push(video);
    voices.push({ file: take.wav, at, duration: take.duration });
    for (const cue of scene.sfx)
      sfx.push({ file: safePath(root, cue.asset), at: at + cue.offset_sec, gainDb: cue.gain_db });
    // Scenes last whole frames: adding up duration_sec would accumulate drift.
    at += mediaDuration(video);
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
