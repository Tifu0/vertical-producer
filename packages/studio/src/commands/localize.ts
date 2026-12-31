import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { assertTransition, CampaignBrief, VARIANT, VariantManifest, voiceOf } from "@vs/contracts";
import { narrate, VOICES } from "../audio/tts/narrate.js";
import { briefProblems } from "../batch/check.js";
import { withDatabase } from "../db.js";
import { mediaDuration } from "../ffmpeg.js";
import { withHeavyLock } from "../lock.js";
import { safePath } from "../paths.js";
import { accountsOf } from "../publishing/accounts.js";
import { type Secrets, systemSecrets } from "../publishing/secrets.js";
import { openStore } from "../publishing/store.js";
import { comparePage } from "../review/compare.js";
import { Translation, textsOf, translate } from "../review/localize.js";
import { insertVariant, type StoredVariant, variantById } from "../review/variants.js";
import { type Render, renderVariant } from "./render.js";

type Print = (line: string) => void;
/** Room to breathe after each voice, as in the originals. */
const AFTER_VOICE_SEC = 0.4;

/** `null` if the arguments are not valid. */
export function parseLocalize(args: readonly string[]) {
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { hold: { type: "boolean", default: false } },
    });
    const [id, file, ...rest] = positionals;
    return id && rest.length === 0 && (file || !values.hold) ? { id, file, hold: values.hold } : null;
  } catch {
    return null;
  }
}

/** English is shorter or longer than Spanish: each voiced scene lasts what its new voice needs. */
async function fitToVoice(root: string, manifest: VariantManifest, voice: typeof narrate) {
  const { tts } = manifest.audio;
  const narrated = manifest.scenes.filter((scene) => scene.renderer === "hyperframes");
  if (!tts || narrated.length === 0) return manifest;
  const lines = narrated.map((scene) => ({
    ...{ text: scene.tts_spoken_text, voiceId: voiceOf(manifest, scene), locale: manifest.locale },
  }));
  const takes = await voice(root, tts.engine, lines);
  const lasts = new Map(takes.map(({ wav }, i) => [narrated[i]?.id, mediaDuration(wav) + AFTER_VOICE_SEC]));
  return {
    ...manifest,
    scenes: manifest.scenes.map((scene) => {
      const duration_sec = Math.ceil((lasts.get(scene.id) ?? scene.duration_sec) * 10) / 10;
      const scale = duration_sec / scene.duration_sec;
      if (!lasts.has(scene.id)) return scene;
      return {
        ...scene,
        duration_sec,
        sfx: scene.sfx.map((cue) => ({ ...cue, offset_sec: cue.offset_sec * scale })),
      };
    }),
  };
}

function spanishWinner(root: string, id: string): StoredVariant {
  const winner = withDatabase(root, (db) => variantById(db, id));
  const { locale } = winner.manifest;
  if (winner.status !== "winner" || locale !== "es")
    throw new Error(`${id} is ${winner.status} in ${locale}: only the Spanish winner is translated`);
  return winner;
}

type Options = { id: string; texts: unknown; hold: boolean };

const MAX_QA_FAILURES = 3;

export async function localizeVariant(
  root: string,
  { id, texts, hold }: Options,
  { render, voice, secrets }: { render: Render; voice: typeof narrate; secrets: Secrets },
  print: Print,
): Promise<boolean> {
  const winner = spanishWinner(root, id);
  const { profile_id: profile, batch_id, campaign_id } = winner.manifest;
  const brief = CampaignBrief.parse(
    JSON.parse(readFileSync(safePath(root, `workspace/batches/${batch_id}/brief.json`), "utf8")),
  );
  if (!brief.derived_locales.includes("en"))
    throw new Error("English is not enabled in brief.derived_locales");
  // Without an account there is nowhere to publish it, and voice and render would be wasted.
  const store = await openStore(root, secrets, fetch);
  const accounts = await accountsOf(store.sql, { profile, locale: "en" }).finally(store.close);
  if (accounts.length === 0) throw new Error(`there is no active English account for ${profile}`);

  const translated = translate(winner.manifest, Translation.parse(texts), VOICES.en);
  const { variant_id } = translated;
  const known = withDatabase(root, (db) =>
    db.prepare("SELECT status, qa_failures FROM variants WHERE id = ?").get(variant_id),
  );
  if (known?.status === "winner") throw new Error(`${variant_id} already exists: it can be published`);
  if (Number(known?.qa_failures) >= MAX_QA_FAILURES)
    throw new Error(`${variant_id} stops after ${MAX_QA_FAILURES} QA failures: tell Germán what fails`);
  // Before the voice, which takes minutes.
  VariantManifest.parse(translated);
  const manifest = await fitToVoice(root, translated, voice);
  const ids = { variant_id, batch_id, campaign_id, profile_id: profile, locale: "en" as const };
  const problems = briefProblems(manifest, brief, ids);
  if (problems.length > 0) throw new Error(problems.join("\n"));
  const result = await render(root, manifest, brief);
  for (const c of result.report.checks.filter((c) => c.status !== "pass"))
    print(`${c.status} ${c.id}: ${c.measured} (expected ${c.expected})`);
  const passed = result.report.verdict === "pass";
  const status = !passed ? "qa_failed" : hold ? "ready_review" : "winner";
  assertTransition(VARIANT, "draft", status);
  withDatabase(root, (db) => insertVariant(db, { slot: winner.slot, manifest, ...result, status }));
  print(`${variant_id} is ${status}: ${result.mp4}`);
  if (status === "ready_review") {
    const page = `workspace/batches/${batch_id}/english.html`;
    const src = `../../${result.mp4.slice("workspace/".length)}`;
    writeFileSync(safePath(root, page), comparePage(brief.title, [{ manifest, report: result.report, src }]));
    print(page);
  }
  return passed;
}

export async function localize(
  { id, file, hold }: NonNullable<ReturnType<typeof parseLocalize>>,
  root: string,
  print: Print,
): Promise<number> {
  if (!file) {
    print(JSON.stringify(textsOf(spanishWinner(root, id).manifest), null, 2));
    return 0;
  }
  const texts: unknown = JSON.parse(readFileSync(file, "utf8"));
  const render: Render = (folder, manifest, brief) => renderVariant(folder, manifest, brief, narrate);
  const tools = { render, voice: narrate, secrets: systemSecrets };
  return (await withHeavyLock(root, () => localizeVariant(root, { id, texts, hold }, tools, print))) ? 0 : 1;
}
