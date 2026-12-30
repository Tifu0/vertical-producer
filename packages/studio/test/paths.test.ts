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

test("acepta rutas propias, existan o no", () => {
  expect(safePath(dir, "workspace/renders/a.mp4")).toBe(join(dir, "workspace", "renders", "a.mp4"));
});

test.each(["workspace/../secreto", "../x", "/etc/passwd", "C:\\x", "packages/studio"])(
  "rechaza %s",
  (path) => {
    expect(() => safePath(dir, path)).toThrow("ruta no permitida");
  },
);

test("rechaza un enlace en cualquier punto de la ruta", () => {
  // «junction» no pide permisos de administrador en Windows.
  symlinkSync(tmpdir(), join(dir, "workspace", "fuera"), "junction");
  expect(() => safePath(dir, "workspace/fuera")).toThrow("enlace");
  expect(() => safePath(dir, "workspace/fuera/a.mp4")).toThrow("enlace");
});
