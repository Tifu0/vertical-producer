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

const call = async (...args: string[]) => {
  const lines: string[] = [];
  return { code: await run(args, dir, (line) => lines.push(line)), out: lines.join("\n") };
};

test("doctor no crea nada y detecta la base sin migrar", async () => {
  const before = JSON.parse((await call("doctor", "--json")).out);
  expect(before.checks.find((c: { id: string }) => c.id === "database").status).toBe("fail");
  expect((await call("db", "migrate")).code).toBe(0);
  const after = JSON.parse((await call("doctor", "--json")).out);
  expect(after.checks.find((c: { id: string }) => c.id === "database").status).toBe("ok");
});

test.each([
  [["inventado"]],
  [["db"]],
  [["doctor", "--nope"]],
  [["master", "workspace/a.mp4"]],
  [["say", "hola", "sobra"]],
  [["say", "--lang", "fr", "hola"]],
  [["say", "--dry-run"]],
  [[]],
])("uso incorrecto: %j", async (args) => {
  const { code, out } = await call(...args);
  expect(code).toBe(2);
  expect(out).toContain("Uso:");
});

test("say --dry-run enseña el texto normalizado", async () => {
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
    out: "Error: No hay nada que decir en «🎉»",
  });
});

test("say avisa si el motor de voz no está instalado", async () => {
  const { code, out } = await call("say", "hola");
  expect(code).toBe(1);
  expect(out).toContain("tools/zonos3/README.md");
});
