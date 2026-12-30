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
  /** Todos los nombres de los archivos de bloqueo, incluidos los de otros sistemas operativos. */
  lockedNames: string[];
  sources: { path: string; text: string }[];
  assets: Record<string, Asset>;
  assetFiles: Record<string, string>;
};

export const policy: Policy = rawPolicy;

/** PyPI trata igual «Kokoro_ONNX», «kokoro.onnx» y «kokoro-onnx». */
const normalize = (name: string) => name.toLowerCase().replace(/[-_.]+/g, "-");

function isBanned(name: string, banned: readonly string[]): boolean {
  return banned.some((rule) =>
    rule.endsWith("/*") ? name.startsWith(rule.slice(0, -1)) : normalize(rule) === normalize(name),
  );
}

/** Muchos paquetes de PyPI declaran el nombre largo de la licencia en vez de su identificador SPDX. */
const PYPI_NAMES: Record<string, string> = {
  "MIT License": "MIT",
  "Apache 2.0": "Apache-2.0",
  "Apache Software License": "Apache-2.0",
};
/** «BSD License» no dice qué variante es, y la de cuatro cláusulas no vale: se anota tras leer su LICENSE. */
const BSD_VARIANTS: Record<string, string> = { "colorama@0.4.6": "BSD-3-Clause" };
export const fromPyPI = (license: string, id: string) =>
  (license === "BSD License" ? BSD_VARIANTS[id] : PYPI_NAMES[license]) ?? license;

/** Entiende «A OR B» y «A AND B». Ante cualquier otra expresión, no la da por buena. */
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
      problems.push(`${name}: paquete bloqueado`);

  for (const p of input.packages) {
    const allowed = p.dev ? [...rules.allowed, ...rules.allowedForDevTools] : rules.allowed;
    const excepted = rules.exceptions.some(
      (e) => e.package === p.name && e.version === p.version && e.license === p.license,
    );
    if (!excepted && !isAllowed(p.license, allowed))
      problems.push(`${p.name}@${p.version}: licencia no permitida (${p.license})`);
  }

  const gsapAllowed = rules.exceptions.some((e) => e.package === "gsap");
  for (const { path, text } of input.sources)
    if (!gsapAllowed && /\bgsap\b/i.test(text)) problems.push(`${path}: usa GSAP`);

  for (const [path, sha256] of Object.entries(input.assetFiles)) {
    const entry = input.assets[path];
    if (!entry) {
      problems.push(`assets/${path}: falta en assets/licenses.json`);
      continue;
    }
    const kind = path.split("/")[0] ?? "";
    if (entry.sha256 !== sha256) problems.push(`assets/${path}: el archivo no coincide con su hash`);
    else if (!(rules.allowedForAssets[kind] ?? []).includes(entry.license))
      problems.push(`assets/${path}: licencia no permitida (${entry.license})`);
  }
  for (const path of Object.keys(input.assets))
    if (!(path in input.assetFiles)) problems.push(`assets/${path}: está en licenses.json y no existe`);

  return problems;
}
