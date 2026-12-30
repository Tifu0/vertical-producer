import { expect, test } from "vitest";
import { longestStill } from "../../src/clip/edits.js";

const scene = { in_sec: 100, out_sec: 112, cuts: [], zooms: [], hook_title: null };

test("a section without edits is one long still stretch", () => {
  expect(longestStill(scene, [], 30)).toEqual({ length: 12, at: 0 });
});

test("shots, removed pauses, zooms and the end of the title count as changes", () => {
  const edited = {
    ...scene,
    hook_title: "Un título",
    cuts: [{ from_sec: 106, to_sec: 107 }],
    zooms: [{ from_sec: 108, to_sec: 110 }],
  };
  // In the finished clip: title 3, cut 6, zoom 7-9, shot 10, end 11.
  expect(longestStill(edited, [50, 111], 30)).toEqual({ length: 3, at: 0 });
});
