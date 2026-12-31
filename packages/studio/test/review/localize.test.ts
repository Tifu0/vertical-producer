import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { VariantManifest } from "@vs/contracts";
import { afterEach, beforeEach, expect, test } from "vitest";
import { clipManifest, storyManifest } from "../../../contracts/test/fixtures.js";
import type { narrate } from "../../src/audio/tts/narrate.js";
import { approve } from "../../src/commands/approve.js";
import { localize, localizeVariant, parseLocalize } from "../../src/commands/localize.js";
import { withDatabase } from "../../src/db.js";
import { ffmpeg } from "../../src/ffmpeg.js";
import { connectManual } from "../../src/publishing/accounts.js";
import { openStore, tokenKey } from "../../src/publishing/store.js";
import { type Translation, textsOf, translate } from "../../src/review/localize.js";
import { variantById } from "../../src/review/variants.js";
import { fakePc, type Pc } from "../publishing/fixture.js";
import { fakeRender, newRoot, reviewBatch } from "./fixture.js";

let root: string;
let ids: string[];
let pc: Pc;
const read = (id: string) => withDatabase(root, (db) => variantById(db, id));
beforeEach(async () => {
  root = newRoot();
  pc = fakePc(root);
  ({ ids } = await reviewBatch(root));
  await approve(
    String(ids[0]),
    root,
    () => {},
    async () => {},
  );
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

const COPY = {
  "/platform_copy/youtube/title": "Title",
  "/platform_copy/youtube/description": "Text",
  "/platform_copy/instagram/caption": "Text",
  "/platform_copy/tiktok/caption": "Text",
  "/platform_copy/x/text": "Hello",
};
const TEXTS = {
  ...COPY,
  "/scenes/0/caption_text": "You lose 4 h",
  "/scenes/0/tts_spoken_text": "You lose four hours.",
  "/scenes/1/caption_text": "The end",
  "/scenes/1/tts_spoken_text": "The end.",
};
const voices: Parameters<typeof narrate>[2][] = [];
/** Every line lasts 2.5 s. */
const voice: typeof narrate = async (folder, _engine, lines) => {
  voices.push(lines);
  const wav = join(folder, "workspace/take.wav");
  ffmpeg(["-y", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono", "-t", "2.5", wav]);
  return lines.map(() => ({ wav, words: [] }));
};
const englishAccount = async () => {
  const { sql, close } = await openStore(root, pc.secrets, pc.tools.fetch);
  const session = { ...pc.tools, sql, key: () => tokenKey(pc.secrets) };
  await connectManual(session, "x", { profile: "prof_a11", locale: "en" }, "@clips_en");
  close();
};
const run = (
  id = ids[0],
  { hold = false, texts = TEXTS as Translation, verdict = "pass" as "pass" | "fail" } = {},
) =>
  localizeVariant(
    ...([root, { id: String(id), texts, hold }] as const),
    { render: fakeRender(verdict), voice, secrets: pc.secrets },
    pc.print,
  );

test("the winner gets an English version that lasts what its voice needs", async () => {
  await englishAccount();
  expect(await run()).toBe(true);
  const { manifest, status } = read(`${ids[0]}_en`);
  expect(status).toBe("winner");
  expect(manifest).toMatchObject({ locale: "en", derived_from: ids[0], version: 1 });
  expect(manifest.scenes.map((s) => s.duration_sec)).toEqual([2.9, 2.9]);
  expect(voices.at(-1)?.[0]).toMatchObject({ locale: "en", text: "You lose four hours." });
  expect(manifest.audio.tts?.voice_id).not.toBe(read(String(ids[0])).manifest.audio.tts?.voice_id);
  await expect(run()).rejects.toThrow(/already exists/);
});

test("without an English account, or for a variant that did not win, nothing is generated", async () => {
  const before = voices.length;
  await expect(run()).rejects.toThrow(/no active English account/);
  await englishAccount();
  await expect(run(ids[1])).rejects.toThrow(/only the Spanish winner/);
  await expect(run(`${ids[0]}`, { texts: COPY })).rejects.toThrow(
    /without translation: \/scenes\/0\/caption_text/,
  );
  expect(voices).toHaveLength(before);
});

test("with --hold it waits for Germán, and approving it changes nothing else", async () => {
  await englishAccount();
  await run(ids[0], { hold: true });
  expect(read(`${ids[0]}_en`).status).toBe("ready_review");
  expect(readFileSync(join(root, String(pc.lines.at(-1))), "utf8")).toContain("You lose 4 h");
  expect(
    await approve(
      `${ids[0]}_en`,
      root,
      () => {},
      async () => {},
    ),
  ).toBe(0);
  expect(ids.map((id) => read(id).status)).toEqual(["winner", "rejected", "rejected"]);
  expect(read(`${ids[0]}_en`).status).toBe("winner");
});

test("a version that fails QA is not published and can be corrected", async () => {
  await englishAccount();
  expect(await run(ids[0], { verdict: "fail" })).toBe(false);
  expect(read(`${ids[0]}_en`).status).toBe("qa_failed");
  expect(await run()).toBe(true);
});

test("a clip keeps its sound, its cuts and its times", () => {
  const original = clipManifest();
  Object.assign(original.scenes[0], { hook_title: "Hola", key_words: ["text"] });
  const winner = VariantManifest.parse(original);
  const texts = { ...COPY, "/scenes/0/caption_text": "My words", "/scenes/0/hook_title": "Hello" };
  expect(() => translate(winner, texts, "voice")).toThrow(/key_words/);
  const english = VariantManifest.parse(
    translate(winner, { ...texts, "/scenes/0/key_words": ["words"] }, "voice"),
  );
  const { caption_text: _, hook_title: __, key_words: ___, ...picture } = english.scenes[0] as any;
  expect(winner.scenes[0]).toMatchObject(picture);
  expect(english.audio).toEqual(winner.audio);
});

test("in a story, whoever speaks needs an English voice", () => {
  const winner = VariantManifest.parse(storyManifest());
  const texts = Object.fromEntries(
    winner.scenes.flatMap((_, i) => [
      [`/scenes/${i}/caption_text`, `Line ${i}`],
      [`/scenes/${i}/tts_spoken_text`, "Line."],
    ]),
  );
  expect(() => translate(winner, { ...COPY, ...texts }, "voice")).toThrow(
    "without translation: /story/cast/0/voice_id, /story/cast/1/voice_id",
  );
});

test("without a file it writes down what has to be translated", async () => {
  await localize({ id: String(ids[0]), file: undefined, hold: false }, root, pc.print);
  const texts = JSON.parse(String(pc.lines.at(-1)));
  expect(Object.keys(texts).sort()).toEqual(Object.keys(TEXTS).sort());
  expect(texts["/scenes/1/caption_text"]).toBe("Fin");
});

test("only texts and voices can change", async () => {
  await englishAccount();
  for (const path of ["/scenes/0/duration_sec", "/scenes/0/claim_ids", "/compliance/ai_facts", "/scenes/0"])
    await expect(run(ids[0], { texts: { ...TEXTS, [path]: 1 } }), path).rejects.toThrow(/only the texts/);
  expect(parseLocalize(["var_1", "--hold"])).toBeNull();
  expect(parseLocalize(["var_1", "a.json", "--hold"])).toEqual({ id: "var_1", file: "a.json", hold: true });
});

test("non-text template_vars and picture/timing changes in inserts, popups or shot are rejected", () => {
  const app = VariantManifest.parse({
    ...VariantManifest.parse(storyManifest()),
    mode: "zero_source",
    story: undefined,
    visual_archetype: "app_demo",
    scenes: [
      {
        id: "sc_demo",
        renderer: "hyperframes",
        template: "app_mockup",
        template_vars: { title: "Hola", taps: "50 50", focus: "10 20", positions: "40", allow_static: true },
        media_assets: ["workspace/a.png"],
        duration_sec: 5,
        caption_text: "Mira",
        tts_spoken_text: "Mira.",
        claim_ids: [],
        sfx: [],
      },
    ],
  });
  const exported = textsOf(app);
  expect(Object.keys(exported)).toContain("/scenes/0/template_vars/title");
  for (const key of ["taps", "focus", "positions", "allow_static"])
    expect(Object.keys(exported)).not.toContain(`/scenes/0/template_vars/${key}`);
  expect(() => translate(app, { ...exported, "/scenes/0/template_vars/taps": "10 10" }, "voice")).toThrow(
    /only the texts|cannot change/,
  );

  const clipRaw = clipManifest();
  clipRaw.scenes[0].popups = [{ at_sec: 6, text: "Antes", emoji: "🔥" }];
  clipRaw.scenes[0].inserts = [{ kind: "figure", from_sec: 8, to_sec: 9, text: "10", label: "Dato" }];
  clipRaw.scenes[0].caption_text = "Tienes 10 puntos";
  const clip = VariantManifest.parse(clipRaw);
  const clipTexts = textsOf(clip);
  expect(() =>
    translate(
      clip,
      {
        ...COPY,
        ...clipTexts,
        "/scenes/0/caption_text": "You have 10 points",
        "/scenes/0/popups": [{ at_sec: 7, text: "Before", emoji: "🔥" }],
      },
      "voice",
    ),
  ).toThrow(/picture|unchanged/);
  expect(() =>
    translate(
      clip,
      {
        ...COPY,
        ...clipTexts,
        "/scenes/0/caption_text": "You have 10 points",
        "/scenes/0/inserts": [{ kind: "figure", from_sec: 8.5, to_sec: 9.5, text: "10", label: "Data" }],
      },
      "voice",
    ),
  ).toThrow(/picture|unchanged/);

  const story = VariantManifest.parse(storyManifest());
  const storyTexts = textsOf(story);
  const changedShot = structuredClone((story.scenes[0] as { shot: Record<string, unknown> }).shot);
  changedShot.set = "street";
  expect(() =>
    translate(
      story,
      {
        ...storyTexts,
        "/story/cast/0/voice_id": "v1",
        "/story/cast/1/voice_id": "v2",
        "/scenes/0/shot": changedShot as never,
      },
      "v1",
    ),
  ).toThrow(/picture|unchanged/);
});

test("localization honors brief.derived_locales and stops after 3 QA failures", async () => {
  await englishAccount();
  const batchId = read(String(ids[0])).batchId;
  const briefFile = join(root, `workspace/batches/${batchId}/brief.json`);
  const brief = JSON.parse(readFileSync(briefFile, "utf8"));
  const before = voices.length;
  writeFileSync(briefFile, JSON.stringify({ ...brief, derived_locales: [] }));
  await expect(run()).rejects.toThrow(/derived_locales|English is not enabled/);
  expect(voices).toHaveLength(before);

  writeFileSync(briefFile, JSON.stringify({ ...brief, derived_locales: ["en"] }));
  expect(await run(ids[0], { verdict: "fail" })).toBe(false);
  expect(await run(ids[0], { verdict: "fail" })).toBe(false);
  expect(await run(ids[0], { verdict: "fail" })).toBe(false);
  await expect(run(ids[0], { verdict: "pass" })).rejects.toThrow(/3 QA failures/);
});
