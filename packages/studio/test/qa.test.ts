import { createHash } from "node:crypto";
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { QA_CHECKS, QAReport } from "@vs/contracts";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { manifest as baseManifest } from "../../contracts/test/fixtures.js";
import { run } from "../src/cli.js";
import { ffmpeg } from "../src/ffmpeg.js";
import { measureLoudness } from "../src/master/measure.js";
import { inspectVideo } from "../src/qa/index.js";
import { paceCheck } from "../src/qa/pace.js";
import { safeZoneCheck } from "../src/qa/safe-zone.js";

const REPO = join(import.meta.dirname, "../../..");
// Fixed gain rather than loudnorm: its dynamic adjustment changes between FFmpeg versions.
const NOISE = "anoisesrc=c=pink:r=48000:seed=7";
let gain: number;
let root: string;
const at = (...parts: string[]) => join(root, "workspace", ...parts);

const manifest = (): any => {
  const m = baseManifest();
  Object.assign(m.scenes[0], { template_vars: {}, claim_ids: ["claim_one"] });
  return m;
};
const brief = (): any => ({
  schema_version: "1.0",
  campaign_id: "camp_demo",
  profile_id: "prof_demo",
  title: "Test",
  objective: "app_promo",
  audience: "people",
  cta: null,
  target_platforms: ["youtube"],
  allowed_archetypes: ["broll_kinetic"],
  duration_sec: { min: 5, max: 45 },
  mode: "zero_source",
  product: { kind: "topic", ref: "notas" },
  banned_words: ["milagro"],
  allowed_claims: [{ id: "claim_one", text: "Busca notas", evidence: "README" }],
});

type Options = { seconds?: number; vf?: string; af?: string; rate?: number; output?: string[] };

/** Video that meets the whole format except for what the options change. */
function video(name: string, options: Options = {}): string {
  const { seconds = 4, vf = "null", af = "anull", rate = 30, output = [] } = options;
  ffmpeg([
    ...["-y", "-f", "lavfi", "-i", `testsrc2=s=1080x1920:r=${rate}`],
    ...["-f", "lavfi", "-i", NOISE, "-t", String(seconds)],
    ...["-vf", `${vf},format=yuv420p`, "-af", `volume=${gain}dB,${af}`],
    ..."-c:v libx264 -preset ultrafast -profile:v high -x264-params 8x8dct=1 -bf 0 -ac 2 -c:a aac".split(" "),
    ..."-use_editlist 0 -movflags +faststart".split(" "),
    ...output,
    at(name),
  ]);
  return name;
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "vs-qa-"));
  for (const dir of ["compositions", "assets", "config"])
    cpSync(join(REPO, dir), join(root, dir), { recursive: true });
  mkdirSync(at());
  mkdirSync(join(root, "assets", "music"), { recursive: true });
  const licenses = JSON.parse(readFileSync(join(root, "assets", "licenses.json"), "utf8"));
  for (const [name, license] of [
    ["a.wav", "MIT"],
    ["nc.wav", "CC-BY-NC-4.0"],
  ] as const) {
    writeFileSync(join(root, "assets", "music", name), name);
    const sha256 = createHash("sha256").update(name).digest("hex");
    licenses[`music/${name}`] = { license, source: "test", sha256, added: "2026-12-30" };
  }
  writeFileSync(join(root, "assets", "licenses.json"), JSON.stringify(licenses));
  writeFileSync(at("brief.json"), JSON.stringify(brief()));
  ffmpeg(["-f", "lavfi", "-i", NOISE, "-t", "4", "-ac", "2", "-c:a", "aac", at("noise.m4a")]);
  gain = -16 - measureLoudness(at("noise.m4a")).lufs;
  video("good.mp4");
}, 60_000);
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

async function qa(mp4: string, change: (m: any) => void = () => {}) {
  const m = manifest();
  change(m);
  const file = at(`${mp4}.json`);
  writeFileSync(file, JSON.stringify(m));
  const lines: string[] = [];
  const args = ["qa", `workspace/${mp4}`, "--manifest", file, "--brief", at("brief.json")];
  const code = await run(args, root, (line) => lines.push(line));
  return { code, out: lines.join("\n") };
}
const failed = (out: string) =>
  QAReport.parse(JSON.parse(out))
    .checks.filter((c) => c.status !== "pass")
    .map((c) => c.id);

test("a correct video passes the 22 checks and leaves its contact sheet", async () => {
  const { code, out } = await qa("good.mp4");
  const report = QAReport.parse(JSON.parse(out));
  expect(failed(out)).toEqual([]);
  expect(report.checks.map((c) => c.id)).toEqual([...QA_CHECKS]);
  expect(code).toBe(0);
  expect(statSync(join(root, report.contact_sheet)).size).toBeGreaterThan(1000);
}, 60_000);

describe("each video defect fails only its own check", () => {
  test.each<[string, Options]>([
    ["resolution", { vf: "scale=720:1280" }],
    ["fps", { rate: 15 }],
    ["video_codec", { output: ["-profile:v", "main", "-x264-params", "8x8dct=0"] }],
    ["pixel_format", { output: ["-pix_fmt", "yuvj420p"] }],
    ["audio_codec", { output: ["-ar", "44100"] }],
    ["duration", { seconds: 2 }],
    ["moov_first", { output: ["-movflags", "-faststart"] }],
    ["no_edit_list", { output: ["-use_editlist", "1"] }],
    ["loudness", { af: "volume=-5dB" }],
    ["true_peak", { af: "asetnsamples=480,volume='if(between(t,1,1.005),11,1)':eval=frame" }],
    ["black_frames", { vf: "drawbox=t=fill:c=black:enable='between(t,1,1.5)'" }],
    ["frozen_frames", { seconds: 5, vf: "loop=loop=90:size=1:start=30" }],
    ["silence", { seconds: 5, af: "volume=0:enable='between(t,1,2.5)',volume=0.6dB" }],
  ])(
    "%s",
    (check, options) => {
      const report = inspectVideo(root, `workspace/${video(`${check}.mp4`, options)}`, manifest());
      expect(report.filter((c) => c.status !== "pass").map((c) => c.id)).toEqual([check]);
    },
    60_000,
  );

  test("file_size", () => {
    cpSync(at("good.mp4"), at("large.mp4"));
    // Almost empty "free" box: 300 MB in size without taking them up on disk.
    const header = Buffer.alloc(8);
    header.writeUInt32BE(300 * 1024 ** 2);
    header.write("free", 4);
    const before = statSync(at("large.mp4")).size;
    appendFileSync(at("large.mp4"), header);
    truncateSync(at("large.mp4"), before + 300 * 1024 ** 2);
    const report = inspectVideo(root, "workspace/large.mp4", manifest());
    expect(report.filter((c) => c.status !== "pass").map((c) => c.id)).toEqual(["file_size"]);
  }, 60_000);

  test("a short silence only warns, and an allowed static scene does not count as frozen", () => {
    video("short.mp4", { af: "volume=0:enable='between(t,1,1.9)',volume=0.6dB" });
    const short = inspectVideo(root, "workspace/short.mp4", manifest());
    expect(short.filter((c) => c.status !== "pass")).toMatchObject([{ id: "silence", status: "warn" }]);

    const m = manifest();
    m.scenes[0].duration_sec = 5;
    m.scenes[0].template_vars = { allow_static: true };
    video("still.mp4", { seconds: 5, vf: "loop=loop=90:size=1:start=30" });
    const still = inspectVideo(root, "workspace/still.mp4", m);
    expect(still.filter((c) => c.status !== "pass")).toEqual([]);
  }, 60_000);
});

describe("each content defect fails only its own check", () => {
  test.each<[string, (m: any) => void]>([
    ["manifest_valid", (m) => m.scenes.push({ ...m.scenes[0] })],
    [
      "banned_words",
      (m) => {
        m.scenes[0].caption_text = "Un MILAGRO para tus notas";
      },
    ],
    [
      "no_url_in_x",
      (m) => {
        m.platform_copy.x.text = "Entra en miapp.com";
      },
    ],
    [
      "claims_backed",
      (m) => {
        m.scenes[0].claim_ids = ["claim_inventado"];
      },
    ],
    [
      "asset_licenses",
      (m) => {
        m.audio.music_track = "assets/music/nc.wav";
      },
    ],
    [
      "disclosure",
      (m) => {
        m.compliance.disclosure.tiktok = false;
      },
    ],
  ])(
    "%s",
    async (check, change) => {
      const { code, out } = await qa("good.mp4", change);
      expect(failed(out)).toEqual([check]);
      expect(code).toBe(1);
    },
    60_000,
  );

  test("music from the bank is valid if it matches its registry entry", async () => {
    mkdirSync(at("music"), { recursive: true });
    writeFileSync(at("music/mine.m4a"), "mia");
    const sha256 = createHash("sha256").update("mia").digest("hex");
    const use = (m: any) => {
      m.audio.music_track = "workspace/music/mine.m4a";
    };
    expect(failed((await qa("good.mp4", use)).out)).toEqual(["asset_licenses"]);
    const entry = { license: "MIT", source: "test", sha256, added: "2026-12-30" };
    writeFileSync(at("music/licenses.json"), JSON.stringify({ "music/mine.m4a": entry }));
    expect(failed((await qa("good.mp4", use)).out)).toEqual([]);
    writeFileSync(at("music/mine.m4a"), "other");
    expect(failed((await qa("good.mp4", use)).out)).toEqual(["asset_licenses"]);
  }, 60_000);

  test("safe_zone", async () => {
    const css = join(root, "compositions", "shared", "base.css");
    const original = readFileSync(css, "utf8");
    writeFileSync(css, original.replace("left: 65px", "left: 20px"));
    try {
      const { out } = await qa("good.mp4");
      expect(failed(out)).toEqual(["safe_zone"]);
      expect(out).toContain("sc_hook");
    } finally {
      writeFileSync(css, original);
    }
  }, 60_000);
});

test("the three templates respect the safe area with long texts", async () => {
  ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=600x1300", "-frames:v", "1", at("app.png")]);
  const m = manifest();
  const caption_text =
    "¿Tu lista de tareas te miente? Así trabaja un electroencefalografista supercalifragilístico.";
  const long = { ...m.scenes[0], caption_text, media_assets: ["workspace/app.png"] };
  m.scenes = [
    long,
    { ...long, template: "captions" },
    {
      ...long,
      template: "app_mockup",
      template_vars: { title: "Todo tu día en una pantalla, sin esfuerzo ni listas" },
    },
  ];
  expect(await safeZoneCheck(root, m)).toMatchObject({ measured: true, status: "pass" });
}, 60_000);

test("a word that pops stays inside the safe area", async () => {
  ffmpeg(["-y", "-f", "lavfi", "-i", "testsrc2=s=600x1300", "-frames:v", "1", at("app.png")]);
  const m = manifest();
  const [intro, long] = ["Hola.", "Supercalifragilisticoespialidoso."];
  // The check looks every 0.25 s: this duration puts the biggest size of the long word at that moment.
  const duration_sec = (0.16 * (intro.length + long.length)) / intro.length;
  const media_assets = ["workspace/app.png"];
  const scene = { ...m.scenes[0], caption_text: `${intro} ${long}`, duration_sec, media_assets };
  const template_vars = { title: "Tu cartera, de un vistazo" };
  m.scenes = [
    { ...scene, template: "captions" },
    { ...scene, id: "sc_demo", template: "app_mockup", template_vars },
  ];
  expect(await safeZoneCheck(root, m)).toMatchObject({ measured: true, status: "pass" });
}, 60_000);

test("an unreadable manifest or incorrect usage produces no report", async () => {
  const broken = await qa("good.mp4", (m) => delete m.scenes);
  expect(broken.code).toBe(1);
  expect(broken.out).toContain("scenes");
  expect(await run(["qa", "workspace/good.mp4"], root, () => {})).toBe(2);
});

test("a promoting brief with zero claim_ids warns in claims_backed", async () => {
  const { code, out } = await qa("good.mp4", (m) => {
    m.scenes[0].claim_ids = [];
  });
  expect(code).toBe(0);
  const check = QAReport.parse(JSON.parse(out)).checks.find((c) => c.id === "claims_backed");
  expect(check?.status).toBe("warn");
});

test("paceCheck uses real word timestamps for story beats when provided", () => {
  const m = manifest();
  m.mode = "story";
  m.visual_archetype = "story_3d";
  m.compliance.ai_facts = ["script_or_copy", "stylized_graphics", "generic_synthetic_voice"];
  m.story = {
    premise: "Bruno busca su pizza perdida en la cocina.",
    ending: "Luna confiesa que se comió la última porción.",
    style: "soft_blocks",
    cast: [
      {
        id: "bruno",
        name: "Bruno",
        personality: "Dramático",
        voice_id: "v_b",
        look: {
          height: "adult",
          skin: "#e9a77c",
          eyes: "#3a2418",
          hair: "#3b2430",
          hair_style: "short",
          outfit: "hoodie",
          top: "#ff7a3d",
          bottom: "#38426e",
          accent: "#f5efe3",
        },
      },
    ],
  };
  m.scenes[0] = {
    ...m.scenes[0],
    template: "story_3d",
    duration_sec: 6,
    caption_text: "Hola uno dos tres cuatro cinco seis siete",
    tts_spoken_text: "Hola uno dos tres cuatro cinco seis siete.",
    shot: {
      speaker: "bruno",
      set: "kitchen",
      camera: { framing: "medium", on: "bruno" },
      actors: [{ id: "bruno", action: "idle", mood: "neutral" }],
      beats: [{ cue: "cinco", zoom: "punch" }],
    },
  };
  // Without real words, "cinco" estimates near ~3.5 s (passes <= 4 s).
  expect(paceCheck(root, m).status).toBe("pass");
  // With real words placing "cinco" early at 1.0 s, the tail lasts 5.0 s (warns > 4 s).
  const words = {
    sc_hook: [
      { word: "Hola", start: 0, end: 0.2 },
      { word: "uno", start: 0.2, end: 0.4 },
      { word: "dos", start: 0.4, end: 0.6 },
      { word: "tres", start: 0.6, end: 0.8 },
      { word: "cuatro", start: 0.8, end: 1.0 },
      { word: "cinco", start: 1.0, end: 1.3 },
      { word: "seis", start: 1.3, end: 1.6 },
      { word: "siete", start: 1.6, end: 2.0 },
    ],
  };
  expect(paceCheck(root, m, words)).toMatchObject({ status: "warn", measured: 5 });
});
