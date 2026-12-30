import * as fc from "fast-check";
import { expect, test } from "vitest";
import { mergeChunks, planChunks } from "../../src/ingest/chunks.js";

const words = (from: number, to: number, shift = 0) =>
  Array.from({ length: Math.floor((to - from) / 0.5) }, (_, i) => {
    const start = from + i * 0.5;
    return { word: `w${start}`, start: start + shift, end: start + 0.4 + shift };
  });

test("up to 30 minutes there is a single chunk", () => {
  expect(planChunks(1800)).toEqual([{ start: 0, end: 1800 }]);
});

test("longer videos are split into 1200 s with 60 s of overlap", () => {
  expect(planChunks(3000)).toEqual([
    { start: 0, end: 1200 },
    { start: 1140, end: 2340 },
    { start: 2280, end: 3000 },
  ]);
  expect(planChunks(2340).at(-1)).toEqual({ start: 1140, end: 2340 });
});

test("a word in the overlap is neither repeated nor lost, even if its timing moves a little", () => {
  fc.assert(
    fc.property(fc.double({ min: -0.1, max: 0.1, noNaN: true }), (shift) => {
      const merged = mergeChunks([
        { start: 0, end: 1200, words: words(0, 1200) },
        { start: 1140, end: 2000, words: words(1140, 2000, shift) },
      ]);
      expect(merged.map((w) => w.word)).toEqual(words(0, 2000).map((w) => w.word));
    }),
  );
});

test("the seam looks for the longest pause of the overlap", () => {
  const spoken = words(1140, 1170);
  const later = words(1172, 1200);
  const merged = mergeChunks([
    { start: 0, end: 1200, words: [...spoken, ...later.map((w) => ({ ...w, word: "worse" }))] },
    { start: 1140, end: 1500, words: [...spoken.map((w) => ({ ...w, word: "worse" })), ...later] },
  ]);
  expect(merged).toEqual([...spoken, ...later]);
});

test("the same word heard on both sides of the seam is kept once", () => {
  const merged = mergeChunks([
    { start: 0, end: 1200, words: [{ word: "largo", start: 1160, end: 1169.9 }] },
    { start: 1140, end: 1500, words: [{ word: "Largo,", start: 1168, end: 1190 }] },
  ]);
  expect(merged).toHaveLength(1);
});

test("a chunk without words does not break the join", () => {
  const last = words(1145, 1300);
  expect(
    mergeChunks([
      { start: 0, end: 1200, words: [] },
      { start: 1140, end: 1500, words: last },
    ]).at(-1),
  ).toEqual(last.at(-1));
});
