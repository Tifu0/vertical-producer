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

test("a clean project passes", () => {
  expect(check({})).toEqual([]);
});

test.each<[string, Partial<Input>, string]>([
  ["GPL", pkg("libre", "GPL-3.0-only"), "libre"],
  ["AGPL", pkg("red", "AGPL-3.0"), "red"],
  ["unknown license", pkg("odd", "Unknown"), "odd"],
  ["MPL in production", pkg("mpl", "MPL-2.0"), "mpl"],
  ["AND with a blocked part", pkg("mixed", "MIT AND GPL-2.0"), "mixed"],
  ["kokoro-onnx in the lockfile", { lockedNames: ["kokoro-onnx"] }, "kokoro-onnx"],
  ["ultralytics", { lockedNames: ["ultralytics"] }, "ultralytics"],
  ["name with another PyPI spelling", { lockedNames: ["Kokoro_ONNX"] }, "Kokoro_ONNX"],
  ["a package from the Remotion scope", { lockedNames: ["@remotion/player"] }, "@remotion/player"],
  [
    "GSAP from a CDN in a composition",
    {
      sources: [
        { path: "compositions/a/index.html", text: '<script src="https://cdn/x/gsap.min.js"></script>' },
      ],
    },
    "compositions/a/index.html",
  ],
  ["asset without an entry", { assetFiles: { "sfx/pop.wav": SHA } }, "sfx/pop.wav"],
  [
    "changed asset",
    { assetFiles: { "sfx/pop.wav": "b".repeat(64) }, assets: { "sfx/pop.wav": asset() } },
    "sfx/pop.wav",
  ],
  ["entry without a file", { assets: { "sfx/pop.wav": asset() } }, "sfx/pop.wav"],
  [
    "CC-BY effect",
    {
      assetFiles: { "sfx/pop.wav": SHA },
      assets: { "sfx/pop.wav": asset({ license: "CC-BY-4.0" }) },
    },
    "sfx/pop.wav",
  ],
  [
    "OFL outside fonts",
    { assetFiles: { "sfx/pop.wav": SHA }, assets: { "sfx/pop.wav": asset({ license: "OFL-1.1" }) } },
    "sfx/pop.wav",
  ],
])("blocks %s", (_name, change, culprit) => {
  const problems = check(change);
  expect(problems).toHaveLength(1);
  expect(problems[0]).toContain(culprit);
});

test.each<[string, Partial<Input>]>([
  ["choosing the permissive option of an OR", pkg("dual", "(MIT OR GPL-3.0)")],
  ["MPL in development tools", pkg("lightningcss", "MPL-2.0", true)],
  ["a CC0 effect", { assetFiles: { "sfx/pop.wav": SHA }, assets: { "sfx/pop.wav": asset() } }],
  [
    "an OFL font",
    { assetFiles: { "fonts/a.woff2": SHA }, assets: { "fonts/a.woff2": asset({ license: "OFL-1.1" }) } },
  ],
])("allows %s", (_name, change) => {
  expect(check(change)).toEqual([]);
});

test("an exception applies to one exact version", () => {
  const exceptions = [
    { package: "odd", version: "1.0.0", license: "LGPL-3.0", use: "u", reason: "r", approved: "2027-01-01" },
  ];
  const withException = { ...policy, exceptions };
  expect(checkLicenses({ ...clean, ...pkg("odd", "LGPL-3.0") }, withException)).toEqual([]);
  const newer = [{ name: "odd", version: "2.0.0", license: "LGPL-3.0", dev: false }];
  expect(checkLicenses({ ...clean, packages: newer }, withException)).toHaveLength(1);
});

test("long PyPI names are compared as SPDX", () => {
  expect(check(pkg("a", fromPyPI("MIT License", "a@1")))).toEqual([]);
  expect(check(pkg("b", fromPyPI("GNU General Public License v3 (GPLv3)", "b@1")))).toHaveLength(1);
  expect(check(pkg("colorama", fromPyPI("BSD License", "colorama@0.4.6")))).toEqual([]);
  expect(check(pkg("other", fromPyPI("BSD License", "other@1")))).toHaveLength(1);
});
