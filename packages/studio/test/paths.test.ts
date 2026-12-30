import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { safePath } from "../src/paths.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "vs-paths-"));
  mkdirSync(join(dir, "workspace"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("accepts own paths, whether or not they exist", () => {
  expect(safePath(dir, "workspace/renders/a.mp4")).toBe(join(dir, "workspace", "renders", "a.mp4"));
});

test.each(["workspace/../secret", "../x", "/etc/passwd", "C:\\x", "packages/studio"])(
  "rejects %s",
  (path) => {
    expect(() => safePath(dir, path)).toThrow("path not allowed");
  },
);

test("rejects a link at any point of the path", () => {
  // "junction" does not need administrator rights on Windows.
  symlinkSync(tmpdir(), join(dir, "workspace", "outside"), "junction");
  expect(() => safePath(dir, "workspace/outside")).toThrow("link");
  expect(() => safePath(dir, "workspace/outside/a.mp4")).toThrow("link");
});
