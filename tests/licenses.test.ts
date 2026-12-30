import { expect, test } from "vitest";
import { type Asset, checkLicenses, fromPyPI, type Input, policy } from "../scripts/license-rules.js";

const SHA = "a".repeat(64);
const clean: Input = {
  packages: [{ name: "zod", version: "4.0.0", license: "MIT", dev: false }],
  lockedNames: ["zod"],
  sources: [],
  assets: {},
  assetFiles: {},
};
const check = (change: Partial<Input>) => checkLicenses({ ...clean, ...change }, policy);
const pkg = (name: string, license: string, dev = false) => ({
  packages: [{ name, version: "1.0.0", license, dev }],
});
const asset = (change: Partial<Asset> = {}): Asset => ({
  license: "CC0-1.0",
  source: "https://kenney.nl",
  sha256: SHA,
  added: "2026-12-30",
  ...change,
});

test("un proyecto limpio pasa", () => {
  expect(check({})).toEqual([]);
});

test.each<[string, Partial<Input>, string]>([
  ["GPL", pkg("libre", "GPL-3.0-only"), "libre"],
  ["AGPL", pkg("red", "AGPL-3.0"), "red"],
  ["licencia desconocida", pkg("raro", "Unknown"), "raro"],
  ["MPL en producción", pkg("mpl", "MPL-2.0"), "mpl"],
  ["AND con una parte bloqueada", pkg("mixto", "MIT AND GPL-2.0"), "mixto"],
  ["kokoro-onnx en el archivo de bloqueo", { lockedNames: ["kokoro-onnx"] }, "kokoro-onnx"],
  ["ultralytics", { lockedNames: ["ultralytics"] }, "ultralytics"],
  ["nombre con otra grafía de PyPI", { lockedNames: ["Kokoro_ONNX"] }, "Kokoro_ONNX"],
  ["un paquete del ámbito de Remotion", { lockedNames: ["@remotion/player"] }, "@remotion/player"],
  [
    "GSAP por CDN en una composición",
    {
      sources: [
        { path: "compositions/a/index.html", text: '<script src="https://cdn/x/gsap.min.js"></script>' },
      ],
    },
    "compositions/a/index.html",
  ],
  ["recurso sin entrada", { assetFiles: { "sfx/pop.wav": SHA } }, "sfx/pop.wav"],
  [
    "recurso cambiado",
    { assetFiles: { "sfx/pop.wav": "b".repeat(64) }, assets: { "sfx/pop.wav": asset() } },
    "sfx/pop.wav",
  ],
  ["entrada sin archivo", { assets: { "sfx/pop.wav": asset() } }, "sfx/pop.wav"],
  [
    "efecto CC-BY",
    {
      assetFiles: { "sfx/pop.wav": SHA },
      assets: { "sfx/pop.wav": asset({ license: "CC-BY-4.0" }) },
    },
    "sfx/pop.wav",
  ],
  [
    "OFL fuera de tipografías",
    { assetFiles: { "sfx/pop.wav": SHA }, assets: { "sfx/pop.wav": asset({ license: "OFL-1.1" }) } },
    "sfx/pop.wav",
  ],
])("bloquea %s", (_name, change, culprit) => {
  const problems = check(change);
  expect(problems).toHaveLength(1);
  expect(problems[0]).toContain(culprit);
});

test.each<[string, Partial<Input>]>([
  ["elegir la opción permisiva de un OR", pkg("dual", "(MIT OR GPL-3.0)")],
  ["MPL en herramientas de desarrollo", pkg("lightningcss", "MPL-2.0", true)],
  ["un efecto CC0", { assetFiles: { "sfx/pop.wav": SHA }, assets: { "sfx/pop.wav": asset() } }],
  [
    "una fuente OFL",
    { assetFiles: { "fonts/a.woff2": SHA }, assets: { "fonts/a.woff2": asset({ license: "OFL-1.1" }) } },
  ],
])("admite %s", (_name, change) => {
  expect(check(change)).toEqual([]);
});

test("una excepción vale para una versión exacta", () => {
  const exceptions = [
    { package: "raro", version: "1.0.0", license: "LGPL-3.0", use: "u", reason: "r", approved: "2027-01-01" },
  ];
  const withException = { ...policy, exceptions };
  expect(checkLicenses({ ...clean, ...pkg("raro", "LGPL-3.0") }, withException)).toEqual([]);
  const newer = [{ name: "raro", version: "2.0.0", license: "LGPL-3.0", dev: false }];
  expect(checkLicenses({ ...clean, packages: newer }, withException)).toHaveLength(1);
});

test("los nombres largos de PyPI se comparan como SPDX", () => {
  expect(check(pkg("a", fromPyPI("MIT License", "a@1")))).toEqual([]);
  expect(check(pkg("b", fromPyPI("GNU General Public License v3 (GPLv3)", "b@1")))).toHaveLength(1);
  expect(check(pkg("colorama", fromPyPI("BSD License", "colorama@0.4.6")))).toEqual([]);
  expect(check(pkg("otro", fromPyPI("BSD License", "otro@1")))).toHaveLength(1);
});
