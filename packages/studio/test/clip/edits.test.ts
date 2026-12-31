import { expect, test } from "vitest";
import { editSounds, insertTimes, longestStill } from "../../src/clip/edits.js";

const scene = { in_sec: 100, out_sec: 112, cuts: [], zooms: [], inserts: [], popups: [], hook_title: null };

test("a section without edits is one long still stretch", () => {
  expect(longestStill(scene, [], 30)).toEqual({ length: 12, at: 0 });
});

test("shots, removed pauses, zooms and the end of the title count as changes", () => {
  const edited = {
    ...scene,
    hook_title: "Un título",
    cuts: [{ from_sec: 106, to_sec: 107 }],
    zooms: [{ from_sec: 108, to_sec: 110, style: "punch" as const }],
  };
  // In the finished clip: title 3, cut 6, zoom 7-9, shot 10, end 11.
  expect(longestStill(edited, [50, 111], 30)).toEqual({ length: 3, at: 0 });
});

test("a slow zoom and a popup are also changes", () => {
  const zooms = [{ from_sec: 100, to_sec: 107, style: "push" as const }];
  const popups = [{ at_sec: 109, text: null, emoji: "🔥" }];
  expect(longestStill({ ...scene, zooms, popups }, [], 30)).toEqual({ length: 3, at: 9 });
});

test("each effect has its sound at its moment of the finished clip", () => {
  const edited = {
    ...scene,
    cuts: [{ from_sec: 102, to_sec: 103 }],
    zooms: [
      { from_sec: 101, to_sec: 102, style: "punch" as const },
      { from_sec: 104, to_sec: 106, style: "push" as const },
      { from_sec: 107, to_sec: 108, style: "hit" as const },
    ],
    popups: [{ at_sec: 109, text: "17.400 €", emoji: null }],
  };
  expect(editSounds(edited, 30).map(({ asset, at }) => [asset.split("/").at(-1), at])).toEqual([
    ["whoosh.wav", 1],
    ["hit.wav", 6],
    ["pop.wav", 8],
  ]);
});

test("an insert covers the same frames of the finished clip, brings a sound and counts as a change", () => {
  const inserts = [{ kind: "image" as const, asset: "workspace/a.png", from_sec: 105, to_sec: 107 }];
  const edited = { ...scene, cuts: [{ from_sec: 102, to_sec: 103 }], inserts };
  expect(insertTimes(edited, 30)).toMatchObject([{ first: 120, frames: 60 }]);
  expect(editSounds(edited, 30)).toMatchObject([{ asset: "assets/sfx/whoosh.wav", at: 4 }]);
  expect(longestStill(edited, [], 30)).toEqual({ length: 5, at: 6 });
});
