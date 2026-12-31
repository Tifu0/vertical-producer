import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VariantManifest } from "@vs/contracts";
import type { Page } from "playwright-core";
import { describe, expect, test } from "vitest";
import { storyManifest } from "../../../contracts/test/fixtures.js";
import { ffmpeg } from "../../src/ffmpeg.js";
import { paceCheck } from "../../src/qa/pace.js";
import {
  beatTimes,
  compileScene,
  gestureSounds,
  type HyperframesScene,
  storyContinuity,
} from "../../src/render/compile.js";
import { openProject, withPage } from "../../src/render/page.js";
import { renderScene } from "../../src/render/scene-cache.js";

const REPO = join(import.meta.dirname, "../../../..");
const WORDS = [
  { word: "Quién", start: 0.5, end: 1 },
  { word: "pizza", start: 1.6, end: 2.1 },
];
type Face = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  mouth: number;
  inside: number;
  clash: boolean;
};
type Story = { draw: (at: number) => void; measure: (id: string, at: number) => Face };

const compile = (edit: (m: any) => void = () => {}, index = 0) => {
  const raw = storyManifest();
  edit(raw);
  const { scenes, story } = VariantManifest.parse(raw);
  return compileScene(REPO, scenes[index] as HyperframesScene, 30, WORDS, story);
};
const shot = (edit: (shot: any) => void) => (m: any) => edit(m.scenes[0].shot);

test("the data of the page has the shot and the looks, and nothing the viewer should not see", () => {
  const data = String(compile().find((f) => f.name === "data.js")?.data);
  expect(data).toContain('"speaker":"bruno"');
  expect(data).not.toContain("voice_b");
  expect(data).not.toContain("gato que no existe");
});

test("an unknown set or style fails and lists the ones there are", () => {
  expect(() => compile(shot((s) => Object.assign(s, { set: "moon_base" })))).toThrow(/moon_base.*kitchen/);
  expect(() => compile((m) => Object.assign(m.story, { style: "marble" }))).toThrow(/marble.*soft_blocks/);
});

test("the template needs a story", () => {
  const { scenes } = VariantManifest.parse(storyManifest());
  expect(() => compileScene(REPO, scenes[0] as HyperframesScene, 30, WORDS)).toThrow("cast of a story");
});

test("each beat sounds when its cue is said, and a line without them is a still stretch", () => {
  const raw = storyManifest();
  const scene = (beats: object[]) => {
    raw.scenes[0].shot.beats = beats;
    return VariantManifest.parse(raw);
  };
  const cue = "pizza";
  const loud = scene([{ cue, zoom: "hit", popup: { emoji: "🍕" } }]);
  const sounds = gestureSounds(loud.scenes[0] as HyperframesScene, WORDS);
  expect(sounds.map(({ asset, at }) => [asset.split("/").at(-1), at])).toEqual([
    ["hit.wav", 1.6],
    ["pop.wav", 1.6],
  ]);
  raw.scenes[0].duration_sec = 20;
  expect(paceCheck(REPO, scene([]))).toMatchObject({ status: "warn", measured: 20 });
  expect(paceCheck(REPO, scene([{ cue, zoom: "punch" }])).measured).toBeLessThan(20);
});

test("the scene passes the lint and renders", async () => {
  const root = mkdtempSync(join(tmpdir(), "vs-story-"));
  try {
    for (const folder of ["compositions", "assets"])
      cpSync(join(REPO, folder), join(root, folder), { recursive: true });
    const { scenes, story } = VariantManifest.parse(storyManifest());
    const scene = { ...(scenes[0] as HyperframesScene), duration_sec: 0.5 };
    const file = await renderScene(root, scene, 24, WORDS, story);
    const log = ffmpeg(["-i", file, "-vf", "signalstats,metadata=print", "-f", "null", "-"]);
    const light = [...log.matchAll(/signalstats\.YAVG=([\d.]+)/g)].map((match) => Number(match[1]));
    expect(light).toHaveLength(12);
    // An empty first frame is just the background, much darker than the set.
    expect(Math.max(...light) - Math.min(...light)).toBeLessThan(10);
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  }
}, 240_000);

describe("staged", () => {
  /** Where the face is at each second. Nothing is drawn: without a GPU each picture takes most of a second. */
  const at = (page: Page, seconds: number[], id = "bruno") =>
    page.evaluate(
      ({ seconds, id }) => {
        const { measure } = (window as unknown as { __story: Story }).__story;
        return seconds.map((second) => measure(id, second));
      },
      { seconds, id },
    );
  const picture = (page: Page, second: number) =>
    page.evaluate((second) => {
      (window as unknown as { __story: Story }).__story.draw(second);
      return document.querySelector<HTMLCanvasElement>("#stage")?.toDataURL() ?? "";
    }, second);
  const hash = (text: string) => createHash("sha256").update(text).digest("hex");

  test("a frame is identical whatever was drawn before, and the picture moves", async () => {
    await withPage(async (page) => {
      await openProject(page, compile());
      const first = hash(await picture(page, 0.7));
      const other = hash(await picture(page, 2));
      expect(hash(await picture(page, 0.7))).toBe(first);
      expect(other).not.toBe(first);
    });
  }, 120_000);

  test("the mouth only opens during the words of the one who speaks", async () => {
    await withPage(async (page) => {
      await openProject(page, compile());
      const seconds = [0.2, 0.6, 0.7, 0.8, 1.3, 1.7, 1.8, 1.9, 2.4];
      const [before = 0, a = 0, b = 0, c = 0, pause = 0, d = 0, e = 0, f = 0, after = 0] = (
        await at(page, seconds)
      ).map((face) => face.mouth);
      expect([before, pause, after]).toEqual([0.02, 0.02, 0.02]);
      expect(Math.max(a, b, c)).toBeGreaterThan(0.06);
      expect(Math.max(d, e, f)).toBeGreaterThan(0.06);
      expect((await at(page, seconds, "luna")).every((face) => face.mouth === 0.02)).toBe(true);
    });
  }, 120_000);

  test("whoever walks in is seen from the first frame, and whoever walks out ends outside", async () => {
    await withPage(async (page) => {
      for (const [action, second] of [
        ["walk_in", 0],
        ["walk_out", 3],
      ] as const) {
        await openProject(
          page,
          compile((m) => {
            m.scenes[0].duration_sec = 3;
            m.scenes[0].shot.camera = { framing: "wide", on: null };
            for (const actor of m.scenes[0].shot.actors) actor.action = action;
          }),
        );
        const inside = [...(await at(page, [second])), ...(await at(page, [second], "luna"))].map(
          (face) => face.inside,
        );
        if (action === "walk_in") expect(Math.min(...inside)).toBeGreaterThan(0.4);
        else expect(Math.max(...inside)).toBeLessThan(0);
      }
    });
  }, 120_000);

  test("whoever walks out while talking is still there at the last word", async () => {
    await withPage(async (page) => {
      await openProject(
        page,
        compile((m) => {
          m.scenes[0].duration_sec = 2.5;
          m.scenes[0].shot.camera = { framing: "wide", on: null };
          m.scenes[0].shot.actors[0].action = "walk_out";
        }),
      );
      const [last, end] = await at(page, [WORDS[1]?.end ?? 0, 2.5]);
      expect(last?.inside).toBeGreaterThan(0.5);
      expect(end?.inside).toBeLessThan(0);
    });
  }, 120_000);

  test("no action puts a hand into the other character", async () => {
    await withPage(async (page) => {
      const clashes: string[] = [];
      for (const action of ["idle", "point", "shrug", "wave", "think", "cheer", "jump"]) {
        await openProject(
          page,
          compile((m) => {
            for (const actor of m.scenes[0].shot.actors) actor.action = "idle";
            m.scenes[0].shot.actors[0].action = action;
          }),
        );
        const seconds = Array.from({ length: 25 }, (_, i) => i / 10);
        const when = (await at(page, seconds)).flatMap((face, i) => (face.clash ? [seconds[i]] : []));
        if (when.length > 0) clashes.push(`${action}: ${when.join(" ")}`);
      }
      expect(clashes).toEqual([]);
    });
  }, 120_000);

  test("the camera gets close when the cue is said, and starts again from the first framing", async () => {
    await withPage(async (page) => {
      const edit = (m: any) => {
        m.scenes[0].duration_sec = 3;
        m.scenes[0].shot.beats = [
          { cue: "Quién", zoom: "punch" },
          { cue: "pizza", zoom: "hit" },
        ];
      };
      const raw = storyManifest();
      edit(raw);
      const scene = VariantManifest.parse(raw).scenes[0] as HyperframesScene;
      const [first = 0, second = 0] = beatTimes(scene, WORDS).map((beat) => beat.at);
      expect(first).toBeLessThan(second);
      expect(second).toBe(1.6);
      await openProject(page, compile(edit));
      const faces = await at(page, [0, first - 0.05, first + 0.2, second - 0.05, second, second + 0.2]);
      const [start = 0, before = 0, punch = 0, held = 0, again = 0, hit = 0] = faces.map(
        (face) => face.right - face.left,
      );
      expect(before / start).toBeLessThan(1.05);
      expect(punch / start).toBeGreaterThan(1.2);
      expect(held / start).toBeGreaterThan(1.2);
      expect(again / start).toBeLessThan(1.05);
      expect(hit / start).toBeGreaterThan(1.2);
    });
  }, 120_000);

  test("an emoji never leaves the safe area while it swings, on either side", async () => {
    await withPage(async (page) => {
      for (const speaker of ["bruno", "luna"]) {
        await openProject(
          page,
          compile(
            shot((s) => Object.assign(s, { speaker, beats: [{ cue: "pizza", popup: { emoji: "🍕" } }] })),
          ),
        );
        const boxes = await page.evaluate(() => {
          const emoji = document.querySelector(".popup .emoji") as HTMLElement;
          return Array.from({ length: 35 }, (_, i) => {
            for (const animation of document.getAnimations()) animation.currentTime = 1600 + i * 40;
            const { left, right } = emoji.getBoundingClientRect();
            return { left, right };
          });
        });
        expect(Math.min(...boxes.map((box) => box.left))).toBeGreaterThanOrEqual(65);
        expect(Math.max(...boxes.map((box) => box.right))).toBeLessThanOrEqual(1080 - 120);
      }
    });
  }, 120_000);

  const framings = ["wide", "medium", "close_up"] as const;
  test.each(framings.flatMap((f) => [[f, "soft_blocks"] as const, [f, "ink_toon"] as const]))(
    "%s in %s: the captions never cover the face, and it stays above the app buttons",
    async (framing, style) => {
      await withPage(async (page) => {
        for (const action of ["jump", "cheer"]) {
          await openProject(
            page,
            compile((m) => {
              m.story.style = style;
              Object.assign(m.scenes[0].shot, {
                camera: { framing, on: "bruno" },
                beats: [
                  { cue: "Extraordinariamente", popup: { emoji: "🍕" } },
                  { cue: "circunstancia", zoom: "hit", popup: { emoji: "🍕" } },
                ],
              });
              m.scenes[0].shot.actors[0].action = action;
              // Without hair the face starts closest to the captions.
              m.story.cast[0].look.hair_style = "bald";
              m.scenes[0].caption_text = "Extraordinariamente sorprendente circunstancia desafortunada";
            }),
          );
          const captions = await page.evaluate(() =>
            // Without the entry animation, which draws them smaller.
            Math.max(
              ...[...document.querySelectorAll<HTMLElement>(".line")].map(
                (l) => 269 + l.offsetTop + l.offsetHeight,
              ),
            ),
          );
          const faces = await at(page, [0, 0.2, 0.28, 0.4, 1, 1.7, 1.8, 2, 2.2]);
          const popups = await page.evaluate(() =>
            [...document.querySelectorAll<HTMLElement>(".popup .emoji")].map((emoji) => {
              const { offsetLeft: x, offsetTop: y, offsetWidth: w } = emoji;
              const parent = emoji.offsetParent as HTMLElement;
              return { right: 65 + parent.offsetLeft + x + w, top: 269 + parent.offsetTop + y };
            }),
          );
          expect(popups).toHaveLength(2);
          for (const { right, top } of popups)
            expect(faces.filter((face) => face.left < right && face.bottom > top)).toEqual([]);
          expect(Math.min(...faces.map((face) => face.top))).toBeGreaterThan(captions);
          expect(Math.max(...faces.map((face) => face.bottom))).toBeLessThan(1248);
        }
      });
    },
    120_000,
  );

  test("cinema_3d, sunset_street, ponytail/jacket, new actions, camera moves, props and popup tones work", async () => {
    const project = compile((m) => {
      m.story.style = "cinema_3d";
      m.story.cast[1].look.hair_style = "ponytail";
      m.story.cast[1].look.outfit = "jacket";
      m.scenes[0].shot.set = "sunset_street";
      m.scenes[0].shot.camera = { framing: "medium", on: null, move: "orbit_180" };
      m.scenes[0].shot.actors = [
        { id: "bruno", action: "walk_forward", mood: "happy" },
        { id: "luna", action: "cross_arms", mood: "smug" },
      ];
      m.scenes[0].shot.prop = { name: "screen", motion: "float", by: "bruno" };
      m.scenes[0].shot.beats = [{ cue: "pizza", popup: { text: "IMAX", emoji: "🎬", tone: "yellow" } }];
    });
    expect(() => compile((m) => Object.assign(m.story, { style: "cinema_3d" }))).not.toThrow();
    expect(() =>
      compile((m) => {
        m.scenes[0].shot.set = "sunset_street";
      }),
    ).not.toThrow();

    await withPage(async (page) => {
      await openProject(page, project);
      const t0 = hash(await picture(page, 0.2));
      const t1 = hash(await picture(page, 1.4));
      expect(hash(await picture(page, 0.2))).toBe(t0);
      expect(t1).not.toBe(t0);
      const toneClass = await page.evaluate(() => document.querySelector(".popup")?.className ?? "");
      expect(toneClass).toContain("tone-yellow");

      await openProject(
        page,
        compile((m) => {
          m.story.style = "cinema_3d";
          m.scenes[0].shot.set = "sunset_street";
          m.scenes[0].shot.camera = { framing: "close_up", on: null, move: "split" };
          m.scenes[0].shot.actors = [
            { id: "bruno", action: "cheer", mood: "happy" },
            { id: "luna", action: "eye_roll", mood: "smug" },
          ];
          m.scenes[0].shot.prop = { name: "ticket", motion: "toss", by: "luna" };
        }),
      );
      const splitVisible = await page.evaluate(() => {
        const el = document.querySelector<HTMLElement>("#split-fx");
        return el ? getComputedStyle(el).display : "missing";
      });
      expect(splitVisible).toBe("block");
      const s0 = hash(await picture(page, 0.3));
      const s1 = hash(await picture(page, 1.2));
      expect(hash(await picture(page, 0.3))).toBe(s0);
      expect(s1).not.toBe(s0);

      const clashes: string[] = [];
      for (const action of ["walk_forward", "cross_arms", "eye_roll", "throw", "stop"]) {
        await openProject(
          page,
          compile((m) => {
            m.story.style = "cinema_3d";
            m.scenes[0].shot.set = "sunset_street";
            m.scenes[0].shot.actors = [
              { id: "bruno", action, mood: "neutral" },
              { id: "luna", action: "idle", mood: "neutral" },
            ];
          }),
        );
        const seconds = Array.from({ length: 20 }, (_, i) => i / 10);
        const when = (await at(page, seconds)).flatMap((face, i) => (face.clash ? [seconds[i]] : []));
        if (when.length > 0) clashes.push(`${action}: ${when.join(" ")}`);
      }
      expect(clashes).toEqual([]);
    });
  }, 180_000);

  test("sunset_street scrolls the avenue when walking, shows open sunset sky, and keeps float props uncropped", async () => {
    await withPage(async (page) => {
      await openProject(
        page,
        compile((m) => {
          m.story.style = "cinema_3d";
          m.scenes[0].shot.set = "sunset_street";
          m.scenes[0].shot.camera = { framing: "medium", on: null, move: "track_back" };
          m.scenes[0].shot.actors = [
            { id: "bruno", action: "walk_forward", mood: "happy" },
            { id: "luna", action: "walk_forward", mood: "smug" },
          ];
          m.scenes[0].shot.prop = { name: "screen", motion: "float", by: "bruno" };
        }),
      );
      const scroll = await page.evaluate(() => {
        const s = (
          window as unknown as { __story: { draw: (t: number) => void; scrollOffset?: () => number } }
        ).__story;
        s.draw(0);
        const start = s.scrollOffset?.();
        s.draw(1.5);
        const moved = s.scrollOffset?.();
        const canvas = document.querySelector<HTMLCanvasElement>("#stage");
        const ctx = document.createElement("canvas");
        ctx.width = 1;
        ctx.height = 1;
        const g = ctx.getContext("2d");
        if (canvas && g) g.drawImage(canvas, 540, 220, 1, 1, 0, 0, 1, 1);
        const px = g ? [...g.getImageData(0, 0, 1, 1).data] : [0, 0, 0, 0];
        return { start, moved, sky: px };
      });
      expect(scroll.start).toBe(0);
      expect(scroll.moved).toBeLessThan(-0.5);
      // Warm orange/indigo sunset sky visible behind the open avenue instead of an opaque building wall.
      expect((scroll.sky[0] ?? 0) > (scroll.sky[1] ?? 0) + 15).toBe(true);

      await openProject(
        page,
        compile((m) => {
          m.story.style = "cinema_3d";
          m.scenes[0].shot.set = "sunset_street";
          m.scenes[0].shot.camera = { framing: "close_up", on: "bruno", move: "orbit_180" };
          m.scenes[0].shot.actors = [
            { id: "bruno", action: "think", mood: "sad" },
            { id: "luna", action: "idle", mood: "neutral" },
          ];
          m.scenes[0].shot.prop = { name: "crown", motion: "float", by: "bruno" };
        }),
      );
      const bounds = await page.evaluate(() => {
        const s = (
          window as unknown as {
            __story: {
              draw: (t: number) => void;
              scrollOffset?: () => number;
              propBounds?: (t: number) => { left: number; right: number } | null;
            };
          }
        ).__story;
        s.draw(1.0);
        return { scroll: s.scrollOffset?.(), prop: s.propBounds?.(1.0) };
      });
      expect(bounds.scroll).toBe(0);
      expect(bounds.prop).not.toBeNull();
      expect(bounds.prop?.left ?? -1).toBeGreaterThanOrEqual(40);
      expect(bounds.prop?.right ?? 9999).toBeLessThanOrEqual(1040);
    });
  }, 120_000);

  test("walking carries street offset and leg phase across cuts and eases smoothly into/out of stops", async () => {
    const raw = storyManifest();
    raw.story.style = "cinema_3d";
    raw.scenes = [
      {
        ...raw.scenes[0],
        id: "sc_walk_a",
        duration_sec: 3,
        shot: {
          ...raw.scenes[0].shot,
          set: "sunset_street",
          camera: { framing: "wide", on: null, move: "track_back" },
          actors: [
            { id: "bruno", action: "walk_forward", mood: "happy" },
            { id: "luna", action: "walk_forward", mood: "neutral" },
          ],
        },
      },
      {
        ...raw.scenes[0],
        id: "sc_walk_b",
        duration_sec: 3,
        shot: {
          ...raw.scenes[0].shot,
          set: "sunset_street",
          camera: { framing: "wide", on: null, move: "track_back" },
          actors: [
            { id: "bruno", action: "walk_forward", mood: "happy" },
            { id: "luna", action: "walk_forward", mood: "smug" },
          ],
        },
      },
      {
        ...raw.scenes[1],
        id: "sc_stop",
        duration_sec: 2.5,
        shot: {
          ...raw.scenes[1].shot,
          set: "sunset_street",
          camera: { framing: "medium", on: null, move: "static" },
          actors: [
            { id: "bruno", action: "idle", mood: "happy" },
            { id: "luna", action: "idle", mood: "smug" },
          ],
        },
      },
    ];
    const parsed = VariantManifest.parse(raw);
    const walks = storyContinuity(parsed.scenes);
    expect(walks[0]).toMatchObject({ startOffset: 0, fromWalk: false, toWalk: true });
    expect(walks[1]?.startOffset).toBeLessThan(-1.5);
    expect(walks[1]).toMatchObject({ fromWalk: true, toWalk: false });
    expect(walks[1]?.walkPhase ?? 0).toBeGreaterThan(2);
    expect(walks[2]?.startOffset).toBeLessThan(walks[1]?.startOffset ?? 0);

    const walkA = compileScene(REPO, parsed.scenes[0] as HyperframesScene, 30, WORDS, parsed.story, walks[0]);
    const walkB = compileScene(REPO, parsed.scenes[1] as HyperframesScene, 30, WORDS, parsed.story, walks[1]);
    const stopC = compileScene(REPO, parsed.scenes[2] as HyperframesScene, 30, WORDS, parsed.story, walks[2]);

    await withPage(async (page) => {
      type WalkDebug = {
        draw: (t: number) => void;
        scrollOffset: () => number;
        walkPace: (t: number) => number;
      };
      await openProject(page, walkA);
      const a = await page.evaluate(() => {
        const s = (window as unknown as { __story: WalkDebug }).__story;
        s.draw(0);
        const start = s.scrollOffset();
        s.draw(3);
        return {
          start,
          end: s.scrollOffset(),
          p0: s.walkPace(0),
          pMid: s.walkPace(1.5),
          pEnd: s.walkPace(3),
        };
      });
      expect(a.p0).toBe(0);
      expect(a.pMid).toBe(1);
      expect(a.pEnd).toBe(1);
      expect(a.end).toBeCloseTo(walks[1]?.startOffset ?? 0, 5);

      await openProject(page, walkB);
      const b = await page.evaluate(() => {
        const s = (window as unknown as { __story: WalkDebug }).__story;
        s.draw(0);
        const start = s.scrollOffset();
        s.draw(3);
        return {
          start,
          end: s.scrollOffset(),
          p0: s.walkPace(0),
          pMid: s.walkPace(1.5),
          pEnd: s.walkPace(3),
        };
      });
      expect(b.start).toBeCloseTo(a.end, 5);
      expect(b.p0).toBe(1);
      expect(b.pMid).toBe(1);
      expect(b.pEnd).toBe(0);

      await openProject(page, stopC);
      const c = await page.evaluate(() => {
        const s = (window as unknown as { __story: WalkDebug }).__story;
        s.draw(0);
        return s.scrollOffset();
      });
      expect(c).toBeCloseTo(b.end, 5);
    });
  }, 120_000);
});
