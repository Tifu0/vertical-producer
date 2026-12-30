import { SpokenText } from "@vs/contracts";
import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { normalize } from "../../src/audio/normalize/index.js";
import { EN } from "./cases.en.js";
import { ES } from "./cases.es.js";

for (const [locale, groups] of [
  ["es", ES],
  ["en", EN],
] as const) {
  describe(locale, () => {
    for (const [group, cases] of Object.entries(groups)) {
      test.each(cases)(`${group}: %s → %s`, (input, spoken) => {
        expect(normalize(input, locale)).toBe(spoken);
      });
    }
  });
}

test("a full sentence keeps its punctuation", () => {
  expect(normalize("El 30/12/2026, por 49 €, ¿subes 21 fotos (o 3 vídeos)?", "es")).toBe(
    "El treinta de diciembre de dos mil veintiséis, por cuarenta y nueve euros, ¿subes veintiuna fotos (o tres vídeos)?",
  );
});

const pieces = fc.constantFrom(
  ..."0123456789.,:/-–%€$£#&@\\+ºª²½°vkMxXh KIA día12",
  "€/mes",
  "http://",
  "99/99/9999",
);
const anyText = fc.oneof(
  fc.string({ unit: "binary", maxLength: 40 }),
  fc.array(pieces, { maxLength: 14 }).map((p) => p.join("")),
);

test.each(["es", "en"] as const)(
  "%s: the output satisfies SpokenText or reports that there is nothing to say",
  (locale) => {
    fc.assert(
      fc.property(anyText, (text) => {
        let spoken: string;
        try {
          spoken = normalize(text, locale);
        } catch (e) {
          expect((e as Error).message).toMatch(/nothing to say|600 characters/);
          return;
        }
        expect(SpokenText.safeParse(spoken).success).toBe(true);
      }),
      { numRuns: 3000 },
    );
  },
);

test("a text that does not fit is rejected instead of cut", () => {
  expect(() => normalize("999.999 ".repeat(60), "es")).toThrow("600 characters");
});
