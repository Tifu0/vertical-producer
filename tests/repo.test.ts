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
  ["a.ts", "// TO" + "DO: later"],
  ["a.ts", "// @ts-" + "ignore"],
])("detects %s", (path, text) => {
  expect(violations([{ path, text }])).toHaveLength(1);
});

test("allows a TODO with a task number", () => {
  expect(violations([{ path: "a.ts", text: "// TO" + "DO S1-05: measure" }])).toEqual([]);
});

test("the repository follows the rules", () => {
  expect(violations(tracked.map(read))).toEqual([]);
});

test("the local links in the documentation exist", () => {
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
