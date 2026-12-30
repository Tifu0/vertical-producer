import rawPolicy from "../config/license-policy.json" with { type: "json" };

type Exception = {
  package: string;
  version: string;
  license: string;
  use: string;
  reason: string;
  approved: string;
};
type Policy = {
  allowed: string[];
  allowedForDevTools: string[];
  allowedForAssets: Record<string, string[]>;
  bannedPackages: string[];
  exceptions: Exception[];
};
export type Asset = { license: string; source: string; sha256: string; added: string };
export type Input = {
  packages: { name: string; version: string; license: string; dev: boolean }[];
  /** Every name in the lockfiles, including those for other operating systems. */
  lockedNames: string[];
  sources: { path: string; text: string }[];
  assets: Record<string, Asset>;
  assetFiles: Record<string, string>;
};

export const policy: Policy = rawPolicy;

/** PyPI treats "Kokoro_ONNX", "kokoro.onnx" and "kokoro-onnx" as the same name. */
const normalize = (name: string) => name.toLowerCase().replace(/[-_.]+/g, "-");

function isBanned(name: string, banned: readonly string[]): boolean {
  return banned.some((rule) =>
    rule.endsWith("/*") ? name.startsWith(rule.slice(0, -1)) : normalize(rule) === normalize(name),
  );
}

/** Many PyPI packages declare the long name of the license instead of its SPDX identifier. */
const PYPI_NAMES: Record<string, string> = {
  "MIT License": "MIT",
  "Apache 2.0": "Apache-2.0",
  "Apache Software License": "Apache-2.0",
};
/** "BSD License" does not say which variant it is, and the four-clause one is not allowed: noted after reading its LICENSE. */
const BSD_VARIANTS: Record<string, string> = { "colorama@0.4.6": "BSD-3-Clause" };
export const fromPyPI = (license: string, id: string) =>
  (license === "BSD License" ? BSD_VARIANTS[id] : PYPI_NAMES[license]) ?? license;

/** Understands "A OR B" and "A AND B". Any other expression is not accepted. */
function isAllowed(expression: string, allowed: readonly string[]): boolean {
  return expression
    .replace(/[()]/g, "")
    .split(/ OR /)
    .some((option) => option.split(/ AND /).every((id) => allowed.includes(id.trim())));
}

export function checkLicenses(input: Input, rules: Policy): string[] {
  const problems: string[] = [];

  for (const name of new Set(input.lockedNames))
    if (isBanned(name, rules.bannedPackages) && !rules.exceptions.some((e) => e.package === name))
      problems.push(`${name}: blocked package`);

  for (const p of input.packages) {
    const allowed = p.dev ? [...rules.allowed, ...rules.allowedForDevTools] : rules.allowed;
    const excepted = rules.exceptions.some(
      (e) => e.package === p.name && e.version === p.version && e.license === p.license,
    );
    if (!excepted && !isAllowed(p.license, allowed))
      problems.push(`${p.name}@${p.version}: license not allowed (${p.license})`);
  }

  const gsapAllowed = rules.exceptions.some((e) => e.package === "gsap");
  for (const { path, text } of input.sources)
    if (!gsapAllowed && /\bgsap\b/i.test(text)) problems.push(`${path}: uses GSAP`);

  for (const [path, sha256] of Object.entries(input.assetFiles)) {
    const entry = input.assets[path];
    if (!entry) {
      problems.push(`assets/${path}: missing from assets/licenses.json`);
      continue;
    }
    const kind = path.split("/")[0] ?? "";
    if (entry.sha256 !== sha256) problems.push(`assets/${path}: the file does not match its hash`);
    else if (!(rules.allowedForAssets[kind] ?? []).includes(entry.license))
      problems.push(`assets/${path}: license not allowed (${entry.license})`);
  }
  for (const path of Object.keys(input.assets))
    if (!(path in input.assetFiles))
      problems.push(`assets/${path}: listed in licenses.json but does not exist`);

  return problems;
}
