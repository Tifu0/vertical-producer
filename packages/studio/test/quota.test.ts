import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { type Fractions, parseUsage, planBatches } from "../src/quota.js";

const fixture = readFileSync(
  join(import.meta.dirname, "../../../tests/fixtures/agy/usage-1.6.4.json"),
  "utf8",
);
const left = (weekly: number, fiveHours = 1): Fractions => ({
  "gemini-weekly": weekly,
  "gemini-5h": fiveHours,
});
const batch = (weekly: number, fiveHours = 0) => ({
  before: left(1),
  after: left(1 - weekly, 1 - fiveHours),
});

test("reads the two limits from the real output of agy 1.6.4", () => {
  expect(parseUsage(fixture)).toEqual({ "gemini-weekly": 0.7434499, "gemini-5h": 0.8781433 });
});

test.each([
  ["empty", ""],
  ["not JSON", "Weekly 74%"],
  ["without one of the limits", fixture.replace("gemini-5h", "gemini-1h")],
  ["with an impossible fraction", fixture.replace("0.7434499", "74.3")],
  ["with an error status", fixture.replace("SUCCESS", "ERROR")],
])("rejects an output that is %s", (_name, output) => {
  expect(() => parseUsage(output)).toThrow("agy usage");
});

test("a quarter of each limit is never touched", () => {
  const history = Array.from({ length: 5 }, () => batch(0.1, 0.1));
  expect(planBatches(left(0.56), history)).toBe(3);
  expect(planBatches(left(0.34), history)).toBe(0);
  expect(planBatches(left(0.1), history)).toBe(0);
});

test("the limit that runs out first decides", () => {
  const history = Array.from({ length: 5 }, () => batch(0.05, 0.2));
  expect(planBatches(left(0.9, 0.7), history)).toBe(2);
});

test("the cost is the median of the last five, so one odd batch does not count", () => {
  const history = [batch(0.1), batch(0.1), batch(0.1), batch(0.1), batch(0.6), batch(0.6)];
  expect(planBatches(left(0.75), history)).toBe(5);
});

test("with fewer than five batches the missing ones count at the assumed cost", () => {
  expect(planBatches(left(0.75), [])).toBe(10);
  expect(planBatches(left(0.75), [batch(0.01), batch(0.01)])).toBe(10);
  expect(planBatches(left(0.75), [batch(0.25), batch(0.25), batch(0.25)])).toBe(2);
});

test("a batch during which the limit was renewed is ignored", () => {
  const renewed = { before: left(0.3), after: left(0.9) };
  expect(planBatches(left(0.75), [renewed, renewed, renewed, renewed, renewed])).toBe(10);
});

test("zero-cost batches (where agy was not used) do not poison the estimate", () => {
  const unused = Array.from({ length: 5 }, () => batch(0, 0));
  expect(planBatches(left(0.75), unused)).toBe(10);
  expect(planBatches(left(0.75), [batch(0, 0), batch(0, 0), batch(0, 0)])).toBe(10);
});
