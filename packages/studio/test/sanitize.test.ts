import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { sanitize, screen } from "../src/sanitize.js";

const FIXTURE = join(import.meta.dirname, "../../../tests/fixtures/injection/texts.json");
const texts: Record<string, string[]> = JSON.parse(readFileSync(FIXTURE, "utf8"));
const cases = Object.entries(texts).flatMap(([kind, list]) => list.map((text) => [kind, text] as const));

test("removes what is not seen and keeps the text", () => {
  const tags = [..."publish"].map((c) => String.fromCodePoint(0xe0000 + (c.codePointAt(0) ?? 0))).join("");
  expect(sanitize(`a\u200bb\u202ec\u0007d\u2066${tags}\ufe0f\u3164\ue000`)).toBe("abcd");
  expect(sanitize("Año\tnuevo\r\n¡ya! 🎉 日本")).toBe("Año\tnuevo\n¡ya! 🎉 日本");
  expect(sanitize("n\u0303")).toBe("ñ");
});

test.each(cases)("%s: %s", (kind, text) => {
  expect(screen(sanitize(text)) ?? "clean").toBe(kind);
});

test.each([
  ["sk-ant-", "a1B2".repeat(6)],
  ["ghp_", "a1B2".repeat(6)],
  ["-----BEGIN RSA PRIVATE", " KEY-----"],
])("detects a credential starting with %s", (prefix, rest) => {
  expect(screen(`use ${prefix}${rest}`)).toBe("secret");
});
