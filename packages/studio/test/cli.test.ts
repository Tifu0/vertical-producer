import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { run } from "../src/cli.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "vs-cli-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const call = (...args: string[]) => {
  const lines: string[] = [];
  return { code: run(args, dir, (line) => lines.push(line)), out: lines.join("\n") };
};

test("doctor no crea nada y detecta la base sin migrar", () => {
  const before = JSON.parse(call("doctor", "--json").out);
  expect(before.checks.find((c: { id: string }) => c.id === "database").status).toBe("fail");
  expect(call("db", "migrate").code).toBe(0);
  const after = JSON.parse(call("doctor", "--json").out);
  expect(after.checks.find((c: { id: string }) => c.id === "database").status).toBe("ok");
});

test.each([[["inventado"]], [["db"]], [["doctor", "--nope"]], [[]]])("uso incorrecto: %j", (args) => {
  const { code, out } = call(...args);
  expect(code).toBe(2);
  expect(out).toContain("Uso:");
});
