import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VariantManifest } from "@vs/contracts";
import { afterAll, beforeAll, expect, test } from "vitest";
import { manifest } from "../../contracts/test/fixtures.js";
import { ffmpeg } from "../src/ffmpeg.js";
import { safeZoneCheck } from "../src/qa/safe-zone.js";
import { compileScene, gestureSounds, type HyperframesScene } from "../src/render/compile.js";
import { renderProject } from "../src/render/hyperframes.js";
import { openProject, withPage } from "../src/render/page.js";
import { renderScene, sceneKey } from "../src/render/scene-cache.js";

const REPO = join(import.meta.dirname, "../../..");
const HOSTILE = '<img src="https://example.com/x.png" onerror=alert(1)></script> gsap';

let root: string;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "vs-render-"));
  cpSync(join(REPO, "compositions"), join(root, "compositions"), { recursive: true });
  cpSync(join(REPO, "assets"), join(root, "assets"), { recursive: true });
  mkdirSync(join(root, "workspace"));
  ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=600x1300", "-frames:v", "1", join(root, "workspace", "app.png")]);
});
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

const scene = (template: string, extra: Partial<HyperframesScene> = {}): HyperframesScene => ({
  id: "sc_demo",
  renderer: "hyperframes",
  template,
  template_vars: {},
  media_assets: [],
  duration_sec: 1,
  caption_text: "Tu lista de tareas te está mintiendo cada mañana",
  tts_spoken_text: "Tu lista de tareas te está mintiendo cada mañana",
  claim_ids: [],
  sfx: [],
  ...extra,
});
const mockup = scene("app_mockup", {
  template_vars: { title: "Todo en una pantalla" },
  media_assets: ["workspace/app.png"],
});

const journey = scene("app_mockup", {
  template_vars: { title: "Todo en una pantalla", taps: "80.0 95.0, -", focus: "50.0 40.0" },
  media_assets: ["workspace/app.png", "workspace/app.png", "workspace/app.png"],
  duration_sec: 3,
});

const frames = (file: string) => {
  const list = join(root, "workspace", "frames.md5");
  ffmpeg(["-y", "-i", file, "-f", "framemd5", list]);
  return readFileSync(list, "utf8");
};

test("external text travels escaped and never as HTML", () => {
  const files = compileScene(root, scene("captions", { caption_text: HOSTILE }), 30);
  const all = files.map((f) => f.data.toString("latin1")).join("\n");
  expect(all).not.toContain("<img");
  expect(all).not.toMatch(/https?:\/\//);
});

test("captions are split by sentence, in short groups and without gaps", () => {
  const caption_text = "¿Tu lista te miente cada mañana? Así se arregla";
  const files = compileScene(root, scene("captions", { caption_text }), 30);
  const data = files.find((f) => f.name === "data.js")?.data.toString() ?? "";
  const { chunks } = JSON.parse(data.slice(data.indexOf("{"), data.lastIndexOf("}") + 1));
  expect(chunks.map((c: { text: string }) => c.text)).toEqual([
    "¿Tu lista te",
    "miente cada mañana?",
    "Así se arregla",
  ]);
  expect(chunks[0].start).toBe(0);
  expect(chunks[1].start).toBe(chunks[0].end);
  expect(chunks.at(-1).end).toBe(1000);
});

test("with a voice, each group appears when it is heard, even if the transcript uses digits", () => {
  const caption_text = "Pierdes cuarenta y nueve minutos. Así se arregla";
  const words = [
    { word: "Pierdes", start: 0.1, end: 0.5 },
    { word: "49", start: 0.5, end: 1.4 },
    { word: "minutos.", start: 1.4, end: 1.8 },
    { word: "Así", start: 2.4, end: 2.6 },
    { word: "se", start: 2.6, end: 2.7 },
    { word: "arregla", start: 2.7, end: 3.2 },
  ];
  const files = compileScene(root, scene("captions", { caption_text, duration_sec: 4 }), 30, words);
  const data = files.find((f) => f.name === "data.js")?.data.toString() ?? "";
  const { chunks } = JSON.parse(data.slice(data.indexOf("{"), data.lastIndexOf("}") + 1));
  const last = chunks.at(-1);
  expect(last.text).toBe("Así se arregla");
  // The voice says it at 2.4 s; the mapping by letters allows some drift.
  expect(last.start).toBeGreaterThan(1700);
  expect(last.start).toBeLessThan(2650);
  expect(last.end).toBe(4000);
});

test("a large text never splits a word in two", async () => {
  // Widths that fit by a fraction of a pixel are rare, so several texts are tried.
  const texts = [
    "Pruébalo en la demo.",
    "Pruébalo hoy en la demo",
    "Ahorradores",
    "Tranquilamente",
    "Inversiones",
  ];
  const split = await withPage(async (page) => {
    const found: string[] = [];
    for (const caption_text of texts) {
      await openProject(page, compileScene(root, scene("kinetic_hook", { caption_text }), 30));
      found.push(
        ...(await page.evaluate(() =>
          [...document.querySelectorAll(".line")].flatMap((line) => {
            const node = line.firstChild as Text;
            return [...node.data.matchAll(/\S+/g)].flatMap(({ 0: word, index }) => {
              const range = document.createRange();
              range.setStart(node, index);
              range.setEnd(node, index + word.length);
              return range.getClientRects().length > 1 ? [word] : [];
            });
          }),
        )),
      );
    }
    return found;
  });
  expect(split).toEqual([]);
}, 60_000);

test("rejects unknown templates and variables", () => {
  expect(() => compileScene(root, scene("made_up"), 30)).toThrow("unknown template");
  expect(() => compileScene(root, scene("captions", { template_vars: { titel: "x" } }), 30)).toThrow("titel");
  expect(() => compileScene(root, scene("app_mockup", { template_vars: { title: "x" } }), 30)).toThrow(
    "image",
  );
});

test("each photo change of the demo has its gesture", () => {
  const vars = (taps: string) => ({ ...journey, template_vars: { title: "x", taps } });
  expect(() => compileScene(root, journey, 30)).not.toThrow();
  expect(() => compileScene(root, vars("80.0 95.0"), 30)).toThrow("3 images need 2 taps");
  expect(() => compileScene(root, vars("80.0 95.0, up"), 30)).toThrow("taps");
});

test("only the key of the changed scene changes, and only if it affects the picture", () => {
  const key = (s: HyperframesScene) => sceneKey(compileScene(root, s, 30));
  const base = scene("captions");
  expect(key({ ...base, id: "sc_other", tts_spoken_text: "otra toma" })).toBe(key(base));
  expect(key({ ...base, caption_text: "Otro texto" })).not.toBe(key(base));
  expect(key({ ...base, duration_sec: 2 })).not.toBe(key(base));
  const before = key(mockup);
  writeFileSync(join(root, "workspace", "app2.png"), "another image");
  expect(key({ ...mockup, media_assets: ["workspace/app2.png"] })).not.toBe(before);
});

test("each gesture happens when the voice says its cue", () => {
  const caption_text = "Abre el menú y mira el mapa. Ya está.";
  const words = [
    { word: "Abre", start: 0, end: 0.4 },
    { word: "el", start: 0.4, end: 0.5 },
    { word: "menú", start: 0.5, end: 1 },
    { word: "y", start: 3, end: 3.1 },
    { word: "mira", start: 3.1, end: 3.4 },
    { word: "el", start: 3.4, end: 3.5 },
    { word: "mapa.", start: 3.5, end: 4 },
    { word: "Ya", start: 5, end: 5.2 },
    { word: "está.", start: 5.2, end: 5.6 },
  ];
  const times = (cues?: string) => {
    const template_vars = { ...journey.template_vars, ...(cues ? { cues } : {}) };
    const timed = { ...journey, caption_text, duration_sec: 6, template_vars };
    const data =
      compileScene(root, timed, 30, words)
        .find((f) => f.name === "data.js")
        ?.data.toString() ?? "";
    return JSON.parse(data.slice(data.indexOf("{"), data.lastIndexOf("}") + 1)).tapTimes;
  };
  const [menu, map] = times("menú | mapa");
  expect(menu).toBeCloseTo(1000, -1);
  expect(map).toBeGreaterThan(3800);
  expect(map).toBeLessThanOrEqual(4000);
  expect(times()).toEqual([2000, 4000]);
  expect(() => times("mapa | menú")).toThrow('"menú"');
  expect(() => times("menú")).toThrow("2 cues");
});

test("each word has the moment when it is spoken, inside its group", () => {
  const words = [
    { word: "Mira", start: 0.2, end: 0.6 },
    { word: "el", start: 0.6, end: 0.7 },
    { word: "mapa", start: 1.5, end: 2 },
  ];
  const files = compileScene(
    root,
    scene("captions", { caption_text: "Mira el mapa", duration_sec: 3 }),
    30,
    words,
  );
  const data = files.find((f) => f.name === "data.js")?.data.toString() ?? "";
  const { chunks } = JSON.parse(data.slice(data.indexOf("{"), data.lastIndexOf("}") + 1));
  expect(chunks[0].words).toEqual([
    { text: "Mira", start: 0 },
    { text: "el", start: 600 },
    { text: "mapa", start: 1500 },
  ]);
});

test("each gesture and the zoom to the focus sound when they are seen, and only a tap clicks", () => {
  expect(gestureSounds(journey, [])).toEqual([
    { asset: "assets/sfx/tap.wav", at: 1, gainDb: -6 },
    { asset: "assets/sfx/whoosh.wav", at: 1, gainDb: -12 },
    { asset: "assets/sfx/whoosh.wav", at: 2, gainDb: -12 },
    // The zoom to the focus.
    { asset: "assets/sfx/whoosh.wav", at: 2.6, gainDb: -12 },
  ]);
  const opening = { ...mockup, template_vars: { title: "x", focus: "50.0 40.0" }, duration_sec: 3 };
  expect(gestureSounds(opening, [])).toEqual([{ asset: "assets/sfx/whoosh.wav", at: 1.1, gainDb: -12 }]);
  expect(gestureSounds(mockup, [])).toEqual([]);
});

test.each([
  ["captions", scene("captions", { caption_text: HOSTILE })],
  ["kinetic_hook", scene("kinetic_hook")],
  ["app_mockup", mockup],
  ["app_mockup with gestures", journey],
])(
  "%s passes the lint and renders",
  async (_name, s) => {
    const file = await renderScene(root, s, 30);
    const log = ffmpeg(["-i", file, "-f", "null", "-"]);
    expect(log).toMatch(/h264.*1080x1920/);
    expect(log).toMatch(new RegExp(`frame=\\s*${s.duration_sec * 30}\\b`));
    const written = statSync(file).mtimeMs;
    expect(await renderScene(root, s, 30)).toBe(file);
    expect(statSync(file).mtimeMs).toBe(written);
  },
  120_000,
);

test("two identical renders produce the same frames", async () => {
  const files = compileScene(root, scene("kinetic_hook"), 30);
  const outputs = ["a.mp4", "b.mp4"].map((name) => join(root, "workspace", name));
  for (const output of outputs) await renderProject(files, output);
  const [a, b] = outputs.map(frames);
  expect(a).toBe(b);
}, 120_000);

test("during the render no request goes out and GSAP does not exist", async () => {
  let hits = 0;
  const server = createServer((_req, res) => {
    hits += 1;
    res.end();
  }).listen(0, "127.0.0.1");
  await new Promise((ready) => server.once("listening", ready));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const probe = `
    fetch("${url}fetch").catch(() => {});
    new Image().src = "${url}img";
    document.fonts.ready.then(() => {
      if (window.gsap) document.body.innerHTML = "";
    });`;
  const files = compileScene(root, scene("captions"), 30).map((f) =>
    f.name === "scene.js" ? { ...f, data: Buffer.from(`${f.data}\n${probe}`) } : f,
  );
  const output = join(root, "workspace", "probe.mp4");
  try {
    await renderProject(files, output);
  } finally {
    server.close();
  }
  expect(hits).toBe(0);
  expect(frames(output)).toBe(frames(await renderScene(root, scene("captions"), 30)));
}, 120_000);

test("after a pause the caption waits for its word, even if the transcript is spelled differently", () => {
  const caption_text = "Está en CaixaBank. Luego sigo.";
  const words = [
    { word: "Está", start: 0, end: 0.4 },
    { word: "en", start: 0.4, end: 0.6 },
    { word: "Kaishavan", start: 0.6, end: 1.2 },
    { word: "Luego", start: 2.5, end: 2.8 },
    { word: "sigo.", start: 2.8, end: 3.2 },
  ];
  const files = compileScene(root, scene("captions", { caption_text, duration_sec: 4 }), 30, words);
  const data = String(files.find((f) => f.name === "data.js")?.data);
  expect(data).toContain('"text":"Luego sigo.","start":2500');
});

const photos = (count: number, extra: Partial<HyperframesScene> = {}) =>
  scene("broll_kinetic", { media_assets: Array(count).fill("workspace/app.png"), duration_sec: 4, ...extra });

const table = (extra: object = {}, caption_text = "Cinco apps o una sola. Gratis.") =>
  scene("comparison", {
    ...{ caption_text, duration_sec: 4 },
    template_vars: {
      ...{ left: "Como siempre", right: "Con la app" },
      ...{ left_points: "Cinco apps | De pago", right_points: "Una sola | Gratis", ...extra },
    },
  });

test("the photos change with their cues, or evenly without them", () => {
  const sounds = (s: HyperframesScene) => gestureSounds(s, []).map((sound) => sound.asset);
  expect(sounds(photos(3))).toEqual(Array(2).fill("assets/sfx/whoosh.wav"));
  expect(() => compileScene(root, photos(0), 30)).toThrow("needs an image");
  const cued = { template_vars: { cues: "Tu lista" } };
  expect(() => compileScene(root, photos(2, cued), 30)).not.toThrow();
  expect(() => compileScene(root, photos(3, cued), 30)).toThrow("2 gestures need 2 cues");
});

test("each photo can say which part of it stays on screen", () => {
  const framed = (positions: string) => compileScene(root, photos(2, { template_vars: { positions } }), 30);
  expect(() => framed("20 | 100")).not.toThrow();
  expect(() => framed("20")).toThrow("2 images need 2 positions");
  expect(() => framed("20 | 101")).toThrow();
});

test("a comparison has two equal columns and only shows figures that are said", () => {
  expect(() => compileScene(root, table(), 30)).not.toThrow();
  expect(gestureSounds(table(), [])).toHaveLength(2);
  expect(() => compileScene(root, table({ right_points: "Una | Gratis | Más" }), 30)).toThrow("same number");
  const behind = (n: number) => ({ ...table(), media_assets: Array(n).fill("workspace/app.png") });
  expect(compileScene(root, behind(1), 30).map((file) => file.name)).toContain("media-0.png");
  expect(() => compileScene(root, behind(2), 30)).toThrow("only has one photo");
  const priced = { left_points: "Cinco apps | 49 € al mes" };
  expect(() => compileScene(root, table(priced), 30)).toThrow("not in the caption: 49");
  expect(() => compileScene(root, table(priced, "Pagas 49 € al mes. Gratis."), 30)).not.toThrow();
});

test("the text of the photos and of the comparison stays in the safe area, also when it pops", async () => {
  const long = "El café de tu barrio abre también los domingos. Ven a desayunar sin prisas.";
  const m = manifest();
  m.scenes = [{ ...photos(2), id: "sc_photos", caption_text: long }, table({}, long)];
  expect(await safeZoneCheck(root, VariantManifest.parse(m))).toMatchObject({ status: "pass" });
}, 60_000);

test("a scene with photos and a comparison keep moving when rendered", async () => {
  for (const one of [photos(2, { duration_sec: 1.5 }), { ...table(), duration_sec: 1.5 }]) {
    const hashes = frames(await renderScene(root, one, 24, []))
      .split("\n")
      .filter((l) => l && !l.startsWith("#"))
      .map((l) => l.split(",").at(-1));
    expect(new Set(hashes).size).toBeGreaterThan(30);
  }
}, 120_000);
