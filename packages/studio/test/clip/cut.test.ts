import { expect, test } from "vitest";
import { cutProblems, pauses, wordsBetween, wordTimes } from "../../src/clip/cut.js";

const words = [
  { word: "Hola", start: 1, end: 1.5 },
  { word: "a", start: 1.6, end: 1.7 },
  { word: "todos.", start: 2.5, end: 3 },
];

test("a cut between words is valid", () => {
  expect(cutProblems(words, { in_sec: 0.9, out_sec: 3.2 })).toEqual([]);
  expect(cutProblems(words, { in_sec: 1, out_sec: 3 })).toEqual([]);
});

test("a cut inside a word is rejected with the nearest valid second", () => {
  expect(cutProblems(words, { in_sec: 1.2, out_sec: 2.8 })).toEqual([
    'in_sec 1.2 splits "Hola": use 0.9 or 1.55',
    'out_sec 2.8 splits "todos.": use 2.4 or 3.1',
  ]);
});

test("the words of the section count from its start", () => {
  expect(wordsBetween(words, { in_sec: 1.55, out_sec: 3.2, cuts: [] }, 30)).toEqual([
    { word: "a", start: 0.05, end: 0.15 },
    { word: "todos.", start: 0.95, end: 1.45 },
  ]);
});

test("removing a pause moves the later words by the same time, in whole frames", () => {
  const cuts = [{ from_sec: 1.8, to_sec: 2.4 }];
  expect(wordsBetween(words, { in_sec: 1, out_sec: 3, cuts }, 30)).toEqual([
    { word: "Hola", start: 0, end: 0.5 },
    { word: "a", start: 0.6, end: 0.7 },
    { word: "todos.", start: 0.9, end: 1.4 },
  ]);
});

test("a long pause is proposed with some air on each side", () => {
  const voice = [
    { start: 0.95, end: 1.75 },
    { start: 2.45, end: 3.05 },
  ];
  expect(pauses(words, voice, { start: 1, end: 3 })).toEqual([{ from_sec: 1.8, to_sec: 2.4 }]);
  // A pause outside the section is not its business.
  expect(pauses(words, voice, { start: 2.4, end: 3 })).toEqual([]);
});

test("a pause is not proposed if it is short or a word was heard in it", () => {
  const short = [
    { start: 1, end: 1.7 },
    { start: 2, end: 3 },
  ];
  expect(pauses([], short, { start: 1, end: 3 })).toEqual([]);
  const quiet = [
    { start: 1, end: 1.5 },
    { start: 2.45, end: 3 },
  ];
  expect(pauses(words, quiet, { start: 1, end: 3 })).toEqual([]);
});

test("the words of a section are listed with the second at which they start", () => {
  expect(wordTimes(words, { start: 1.2, end: 3 })).toBe("1.6 a 2.5 todos.");
});
