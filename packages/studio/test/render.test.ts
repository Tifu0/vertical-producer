import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { ffmpeg } from "../src/ffmpeg.js";
import { compileScene, type HyperframesScene } from "../src/render/compile.js";
import { renderProject } from "../src/render/hyperframes.js";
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

const frames = (file: string) => {
  const list = join(root, "workspace", "frames.md5");
  ffmpeg(["-y", "-i", file, "-f", "framemd5", list]);
  return readFileSync(list, "utf8");
};

test("el texto externo viaja escapado y nunca como HTML", () => {
  const files = compileScene(root, scene("captions", { caption_text: HOSTILE }), 30);
  const all = files.map((f) => f.data.toString("latin1")).join("\n");
  expect(all).not.toContain("<img");
  expect(all).not.toMatch(/https?:\/\//);
});

test("los subtítulos se cortan por frases, en grupos cortos y sin huecos", () => {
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

test("rechaza plantillas y variables desconocidas", () => {
  expect(() => compileScene(root, scene("inventada"), 30)).toThrow("plantilla desconocida");
  expect(() => compileScene(root, scene("captions", { template_vars: { titel: "x" } }), 30)).toThrow("titel");
  expect(() => compileScene(root, scene("app_mockup", { template_vars: { title: "x" } }), 30)).toThrow(
    "imagen",
  );
});

test("solo cambia la clave de la escena que cambia, y solo si afecta a la imagen", () => {
  const key = (s: HyperframesScene) => sceneKey(compileScene(root, s, 30));
  const base = scene("captions");
  expect(key({ ...base, id: "sc_otra", tts_spoken_text: "otra toma" })).toBe(key(base));
  expect(key({ ...base, caption_text: "Otro texto" })).not.toBe(key(base));
  expect(key({ ...base, duration_sec: 2 })).not.toBe(key(base));
  const before = key(mockup);
  writeFileSync(join(root, "workspace", "app2.png"), "otra imagen");
  expect(key({ ...mockup, media_assets: ["workspace/app2.png"] })).not.toBe(before);
});

test.each([
  ["captions", scene("captions", { caption_text: HOSTILE })],
  ["kinetic_hook", scene("kinetic_hook")],
  ["app_mockup", mockup],
])(
  "%s pasa el lint y se renderiza",
  async (_name, s) => {
    const file = await renderScene(root, s, 30);
    const log = ffmpeg(["-i", file, "-f", "null", "-"]);
    expect(log).toMatch(/h264.*1080x1920/);
    expect(log).toMatch(/frame=\s*30\b/);
    const written = statSync(file).mtimeMs;
    expect(await renderScene(root, s, 30)).toBe(file);
    expect(statSync(file).mtimeMs).toBe(written);
  },
  120_000,
);

test("dos renders iguales producen los mismos fotogramas", async () => {
  const files = compileScene(root, scene("kinetic_hook"), 30);
  const outputs = ["a.mp4", "b.mp4"].map((name) => join(root, "workspace", name));
  for (const output of outputs) await renderProject(files, output);
  const [a, b] = outputs.map(frames);
  expect(a).toBe(b);
}, 120_000);

test("durante el render no sale ninguna petición ni existe GSAP", async () => {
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
