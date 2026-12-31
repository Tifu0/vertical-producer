import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { run } from "../src/cli.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "vs-cli-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const call = async (...args: string[]) => {
  const lines: string[] = [];
  return { code: await run(args, dir, (line) => lines.push(line)), out: lines.join("\n") };
};

test("doctor creates nothing and detects an unmigrated database", async () => {
  const before = JSON.parse((await call("doctor", "--json")).out);
  expect(before.checks.find((c: { id: string }) => c.id === "database").status).toBe("fail");
  expect((await call("db", "migrate")).code).toBe(0);
  const after = JSON.parse((await call("doctor", "--json")).out);
  expect(after.checks.find((c: { id: string }) => c.id === "database").status).toBe("ok");
});

test.each([
  [["made-up"]],
  [["db"]],
  [["doctor", "--nope"]],
  [["master", "workspace/a.mp4"]],
  [["say", "hola", "extra"]],
  [["say", "--lang", "fr", "hola"]],
  [["say", "--dry-run"]],
  [["say", "--from", "workspace/a.wav", "--dry-run"]],
  [["say", "--from", "workspace/a.wav", "hola"]],
  [["sheet", "abc"]],
  [["sheet", "abc", "--at", "3", "--in", "1", "--out", "2"]],
  [["words", "abc", "--in", "3"]],
  [["batch", "start"]],
  [["batch", "discard"]],
  [["fit"]],
  [["gc", "--days", "0"]],
  [["batch", "approve", "bat_a11"]],
  [["ingest", "video.mp4"]],
  [["ingest", "video.mp4", "--rights", "found-it"]],
  [[]],
])("incorrect usage: %j", async (args) => {
  const { code, out } = await call(...args);
  expect(code).toBe(2);
  expect(out).toContain("Usage:");
});

test("say --dry-run shows the normalized text", async () => {
  expect(await call("say", "--dry-run", "30/12/2026, 49 €")).toEqual({
    code: 0,
    out: "treinta de diciembre de dos mil veintiséis, cuarenta y nueve euros",
  });
  expect(await call("say", "--dry-run", "--lang", "en", "$49")).toEqual({
    code: 0,
    out: "forty-nine dollars",
  });
  expect(await call("say", "--dry-run", "🎉")).toEqual({
    code: 1,
    out: 'Error: There is nothing to say in "🎉"',
  });
});

test("without agy no batch fits", async () => {
  vi.stubEnv("PATH", dir);
  const { code, out } = await call("quota", "--plan");
  vi.unstubAllEnvs();
  expect(code).toBe(1);
  expect(out).toContain("Batches that fit: 0");
});

test("say reports when the voice engine is not installed", async () => {
  const { code, out } = await call("say", "hola");
  expect(code).toBe(1);
  expect(out).toContain("tools/zonos3/README.md");
});
