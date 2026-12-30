import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, test } from "vitest";
import { violations } from "../scripts/repo-rules.js";

const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(existsSync);
const read = (path: string) => ({ path, text: readFileSync(path, "utf8") });

test.each([
  ["workspace/studio.db", ""],
  ["assets/master.mp4", ""],
  [".env.local", ""],
  ["a.ts", "// TO" + "DO: luego"],
  ["a.ts", "// @ts-" + "ignore"],
])("detecta %s", (path, text) => {
  expect(violations([{ path, text }])).toHaveLength(1);
});

test("admite un pendiente con número de tarea", () => {
  expect(violations([{ path: "a.ts", text: "// TO" + "DO S1-05: medir" }])).toEqual([]);
});

test("el repositorio cumple las reglas", () => {
  expect(violations(tracked.map(read))).toEqual([]);
});

test("los enlaces locales de la documentación existen", () => {
  const broken = tracked
    .filter((f) => f.endsWith(".md"))
    .flatMap((file) => {
      const prose = readFileSync(file, "utf8").replace(/^```[\s\S]*?^```/gm, "");
      return [...prose.matchAll(/\]\(([^)\s:]+)\)/g)]
        .map((m) => (m[1] ?? "").split("#")[0] ?? "")
        .filter((target) => target && !existsSync(join(dirname(file), target)))
        .map((target) => `${file} -> ${target}`);
    });
  expect(broken).toEqual([]);
});
