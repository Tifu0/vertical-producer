import { readFileSync } from "node:fs";
import { extname, join } from "node:path";
import type { VariantManifest } from "@vs/contracts";
import { z } from "zod";
import type { Transcript } from "../audio/transcribe.js";
import { safePath } from "../paths.js";

export type HyperframesScene = Extract<VariantManifest["scenes"][number], { renderer: "hyperframes" }>;
export type ProjectFile = { name: string; data: Buffer };

// El QA lee `allow_static` para no exigir movimiento; las plantillas lo ignoran.
const Common = z.strictObject({ allow_static: z.boolean().optional() });

const TEMPLATES: Record<string, { vars: z.ZodType; needsImage: boolean }> = {
  captions: { vars: Common, needsImage: false },
  kinetic_hook: { vars: Common, needsImage: false },
  app_mockup: { vars: Common.extend({ title: z.string().min(1).max(60) }), needsImage: true },
};
const IMAGE = /^\.(png|jpe?g|webp)$/i;
const MAX_WORDS = 5;

/**
 * Second at which a fraction of the text has been spoken. It counts letters, not words, because the transcript
 * writes "49 €" where the caption or the script may say something else.
 */
function timeAt(fraction: number, words: Transcript["words"], durationSec: number): number {
  const total = words.reduce((sum, w) => sum + w.word.trim().length, 0);
  if (total === 0) return fraction * durationSec;
  let left = fraction * total;
  for (const { word, start, end } of words) {
    const length = word.trim().length;
    if (left < length) return start + (left / length) * (end - start);
    left -= length;
  }
  return durationSec;
}

/** Grupos de hasta 5 palabras que no cruzan frases, que aparecen cuando se oyen. */
function chunkCaption(text: string, durationSec: number, words: Transcript["words"]) {
  const groups = text.split(/(?<=[.?!…])\s+/).flatMap((sentence) => {
    const parts = sentence.split(/\s+/).filter(Boolean);
    const count = Math.ceil(parts.length / MAX_WORDS);
    const cut = (i: number) => Math.round((i * parts.length) / count);
    return Array.from({ length: count }, (_, i) => parts.slice(cut(i), cut(i + 1)).join(" "));
  });
  const letters = groups.reduce((sum, group) => sum + group.length, 0);
  let done = 0;
  const starts = groups.map((group) => {
    const at = done === 0 ? 0 : timeAt(done / letters, words, durationSec);
    done += group.length;
    return Math.round(at * 1000);
  });
  return groups.map((text, i) => ({
    text,
    start: starts[i] ?? 0,
    end: starts[i + 1] ?? Math.round(durationSec * 1000),
  }));
}

/** `<` cerraría el script si HyperFrames lo incrusta, y busca URL en el proyecto para descargarlas. */
const toScript = (value: unknown) =>
  `window.SCENE = ${JSON.stringify(value).replaceAll("<", "\\u003c").replaceAll("/", "\\/")};\n`;

/** Convierte una escena en un proyecto de HyperFrames autocontenido. No escribe en disco. */
export function compileScene(
  root: string,
  scene: HyperframesScene,
  fps: number,
  words: Transcript["words"] = [],
): ProjectFile[] {
  const template = Object.hasOwn(TEMPLATES, scene.template) ? TEMPLATES[scene.template] : undefined;
  if (!template) throw new Error(`plantilla desconocida: ${scene.template}`);
  const vars = template.vars.safeParse(scene.template_vars);
  if (!vars.success) throw new Error(`${scene.id}: ${z.prettifyError(vars.error)}`);
  if (template.needsImage && scene.media_assets.length === 0)
    throw new Error(`${scene.id}: ${scene.template} necesita una imagen`);

  const media = scene.media_assets.map((path, i) => {
    if (!IMAGE.test(extname(path))) throw new Error(`${scene.id}: ${path} no es una imagen admitida`);
    return { name: `media-${i}${extname(path)}`, data: readFileSync(safePath(root, path)) };
  });
  const data = {
    duration: scene.duration_sec,
    vars: vars.data,
    chunks: chunkCaption(scene.caption_text, scene.duration_sec, words),
    media: media.map((file) => file.name),
  };
  const compositions = join(root, "compositions");
  const html = readFileSync(join(compositions, scene.template, "index.html"), "utf8")
    .replace("{{duration}}", String(scene.duration_sec))
    .replace("{{fps}}", String(fps));
  return [
    { name: "index.html", data: Buffer.from(html) },
    { name: "data.js", data: Buffer.from(toScript(data)) },
    ...["base.css", "scene.js"].map((name) => ({
      name,
      data: readFileSync(join(compositions, "shared", name)),
    })),
    { name: "archivo.woff2", data: readFileSync(join(root, "assets", "fonts", "archivo.woff2")) },
    ...media,
  ];
}
