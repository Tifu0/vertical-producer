import { expect, test } from "vitest";
import { outline } from "../../src/ingest/outline.js";

const say = (text: string, from = 0) =>
  text.split(" ").map((word, i) => ({ word, start: from + i, end: from + i + 0.5 }));

test("one line per sentence, with the time it is heard", () => {
  expect(outline([...say("Hola a todos."), ...say("Hoy toca vídeo", 3)])).toEqual([
    [
      { start: 0, end: 2.5, text: "Hola a todos." },
      { start: 3, end: 5.5, text: "Hoy toca vídeo" },
    ],
  ]);
});

test("a long pause also starts a line", () => {
  expect(outline([...say("uno dos"), ...say("tres", 9)])[0]?.map((l) => l.text)).toEqual(["uno dos", "tres"]);
});

test("each part fits in 40 KB and no line is lost", () => {
  const words = say(Array.from({ length: 12_000 }, (_, i) => `palabrita${i}${i % 9 ? "" : "."}`).join(" "));
  const parts = outline(words);
  expect(parts.length).toBeGreaterThan(1);
  for (const part of parts) expect(Buffer.byteLength(JSON.stringify(part))).toBeLessThanOrEqual(40_000);
  expect(
    parts
      .flat()
      .map((l) => l.text)
      .join(" "),
  ).toBe(words.map((w) => w.word).join(" "));
});
