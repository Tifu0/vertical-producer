import { expect, test } from "vitest";
import { cutProblems, wordsBetween } from "../../src/clip/cut.js";

const words = [
  { word: "Hola", start: 1, end: 1.5 },
  { word: "a", start: 1.6, end: 1.7 },
  { word: "todos.", start: 2.5, end: 3 },
];

test("a cut between words is valid", () => {
  expect(cutProblems(words, 0.9, 3.2)).toEqual([]);
  expect(cutProblems(words, 1, 3)).toEqual([]);
});

test("a cut inside a word is rejected with the nearest valid second", () => {
  expect(cutProblems(words, 1.2, 2.8)).toEqual([
    'in_sec 1.2 splits "Hola": use 0.9 or 1.55',
    'out_sec 2.8 splits "todos.": use 2.4 or 3.1',
  ]);
});

test("the words of the section count from its start", () => {
  expect(wordsBetween(words, 1.55, 3.2)).toEqual([
    { word: "a", start: 0.05, end: 0.15 },
    { word: "todos.", start: 0.95, end: 1.45 },
  ]);
});
