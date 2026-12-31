import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { CAPTION_AREA, photograph } from "../../src/clip/captions.js";
import type { ClipScene } from "../../src/clip/layout.js";
import { ffmpegBytes } from "../../src/ffmpeg.js";
import { compileCaptions } from "../../src/render/compile.js";

const ROOT = join(import.meta.dirname, "../../../..");
const scene = (extra: Partial<ClipScene>): ClipScene => ({
  ...{
    id: "sc_test",
    renderer: "clip",
    duration_sec: 2,
    caption_text: "gjpqy, ¿pagué?",
    claim_ids: [],
    sfx: [],
  },
  ...{ source_sha256: "0".repeat(64), in_sec: 0, out_sec: 2, layout: "face_track", crops: [] },
  ...{
    tts_spoken_text: null,
    cuts: [],
    zooms: [],
    inserts: [],
    popups: [],
    key_words: [],
    hook_title: null,
    ...extra,
  },
});

/** First and last row of the frame with something drawn, once the text has come in. */
async function rows(clip: ClipScene, picture = -1): Promise<[number, number]> {
  const folder = mkdtempSync(join(tmpdir(), "vs-captions-"));
  try {
    await photograph(compileCaptions(ROOT, clip, [], 30), 30, clip.duration_sec, folder, CAPTION_AREA);
    const last =
      readdirSync(folder)
        .filter((n) => n.endsWith(".png"))
        .sort()
        .at(picture) ?? "";
    const input = [
      "-i",
      join(folder, last),
      "-vf",
      "alphaextract",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "gray",
      "pipe:1",
    ];
    const alpha = ffmpegBytes(input);
    const { width, height, y } = CAPTION_AREA;
    expect(alpha).toHaveLength(width * height);
    const drawn = Array.from({ length: height }, (_, row) => row).filter((row) =>
      alpha.subarray(row * width, (row + 1) * width).some((value) => value > 0),
    );
    expect(readFileSync(join(folder, "list.txt"), "utf8")).toContain(last);
    return [y + (drawn[0] ?? 0), y + (drawn.at(-1) ?? 0)];
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

test("the outline and the descenders are not cut off at the bottom", async () => {
  const [, bottom] = await rows(scene({}));
  expect(bottom).toBeLessThan(CAPTION_AREA.y + CAPTION_AREA.height - 1);
  expect(bottom).toBeGreaterThan(1248);
}, 30_000);

test("in the stacked layouts the captions go over the seam, away from the face", async () => {
  const area = { x: 0, y: 0, w: 1920, h: 1080 };
  const [top, bottom] = await rows(scene({ layout: "screen_over_cam", crops: [area, area] }));
  expect(top).toBeGreaterThan(450);
  expect(bottom).toBeLessThan(760);
}, 30_000);

test("the hook title is at the top of the safe area at first and then goes away", async () => {
  const clip = scene({ duration_sec: 4, out_sec: 4, hook_title: "Perdí la mitad de mi dinero con 18 años" });
  // Sixth picture: the entrance has ended. The last one is after the title.
  const [top] = await rows(clip, 6);
  expect(top).toBeGreaterThanOrEqual(CAPTION_AREA.y);
  expect(top).toBeLessThan(320);
  const [after] = await rows(clip);
  expect(after).toBeGreaterThan(900);
}, 30_000);

test("only the chosen words stand out, whatever their punctuation", () => {
  const clip = scene({ caption_text: "Tengo 17.400 € invertidos, de verdad.", key_words: ["invertidos"] });
  const data =
    compileCaptions(ROOT, clip, [], 30)
      .find((f) => f.name === "data.js")
      ?.data.toString() ?? "";
  const { chunks } = JSON.parse(data.slice(data.indexOf("{"), data.lastIndexOf("}") + 1));
  const words: { text: string; key: boolean }[] = chunks.flatMap((c: { words: object[] }) => c.words);
  expect(words.filter((w) => w.key).map((w) => w.text)).toEqual(["invertidos,"]);
});

test("a figure and its emoji appear at the top at their moment and then go away", async () => {
  const popups = [{ at_sec: 1, text: "17.400 €", emoji: "🔥" }];
  const clip = scene({ duration_sec: 4, out_sec: 4, popups });
  const [top] = await rows(clip, -8);
  expect(top).toBeGreaterThanOrEqual(CAPTION_AREA.y);
  expect(top).toBeLessThan(380);
  const [after] = await rows(clip);
  expect(after).toBeGreaterThan(900);
}, 30_000);

test("a group is not seen before its moment", async () => {
  const clip = scene({ caption_text: "Sí. Una frase bastante larga que ocupa dos líneas." });
  const [top] = await rows(clip, 1);
  const [later] = await rows(clip);
  expect(top).toBeGreaterThan(later + 50);
}, 30_000);
