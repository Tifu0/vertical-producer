import { createHash } from "node:crypto";
import type { Disclosure, QAReport, VariantManifest } from "@vs/contracts";
import { openingOf } from "../batch/check.js";

export type Candidate = {
  manifest: VariantManifest;
  report: QAReport;
  /** From the page to the video. */
  src: string;
};

const NETWORKS: Record<keyof Disclosure, string> = {
  youtube: "YouTube",
  instagram: "Instagram",
  tiktok: "TikTok",
  x: "X",
  eu_visible_notice: "Aviso visible (UE)",
};

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const html = (text: string) => text.replace(/[&<>"]/g, (c) => ENTITIES[c] ?? c);

/** Typed by Germán to approve outside Claude Code. It belongs to one MP4: another version has another code. */
export const approvalCode = (mp4Sha256: string) =>
  createHash("sha256").update(`approve:${mp4Sha256}`).digest("hex").slice(0, 6);

const SCRIPT = `const videos = [...document.querySelectorAll("video")];
for (const video of videos) video.addEventListener("play", () => {
  for (const other of videos) if (other !== video) other.pause();
});`;
const STYLE = `body{margin:0;padding:24px;background:#14161b;color:#f2f2f2;font:16px/1.45 system-ui,sans-serif}
main{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:24px}
video{width:100%;aspect-ratio:9/16;max-height:72vh;background:#000;border-radius:8px}
h2{font-size:1.15rem;margin:12px 0 8px;overflow-wrap:anywhere}
dl{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:0}
dt{color:#a5abb8}dd{margin:0;overflow-wrap:anywhere}`;
const integrity = (text: string) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

function column({ manifest, report, src }: Candidate, index: number): string {
  const seconds = manifest.scenes.reduce((sum, s) => sum + s.duration_sec, 0);
  const warnings = report.checks.filter((c) => c.status !== "pass").map((c) => `${c.id}: ${c.measured}`);
  const labels = Object.entries(NETWORKS).filter(([key]) => manifest.compliance.disclosure[key as "x"]);
  const facts = {
    Título: manifest.platform_copy.youtube.title,
    Gancho: manifest.hook_strategy,
    Formato: manifest.visual_archetype,
    Duración: `${seconds.toFixed(1)} s`,
    Versión: String(manifest.version),
    "Avisos de QA": warnings.join("; ") || "ninguno",
    "Etiqueta de IA": labels.map(([, name]) => name).join(", ") || "ninguna",
    Código: approvalCode(report.mp4_sha256),
  };
  const rows = Object.entries(facts).map(([name, value]) => `<dt>${name}</dt><dd>${html(value)}</dd>`);
  return `<section><video controls preload="metadata" src="${html(src)}"></video>
<h2>${index + 1}. ${html(openingOf(manifest))}</h2><dl>${rows.join("")}</dl></section>`;
}

/** One file that opens without a server. The CSP leaves out everything that is not a video of this PC. */
export function comparePage(title: string, candidates: readonly Candidate[]): string {
  const csp = `default-src 'none'; media-src file:; style-src ${integrity(STYLE)}; script-src ${integrity(SCRIPT)}`;
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<title>${html(title)}</title><style>${STYLE}</style></head>
<body><h1>${html(title)}</h1><main>${candidates.map(column).join("\n")}</main>
<script>${SCRIPT}</script></body></html>
`;
}
