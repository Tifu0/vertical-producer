import { z } from "zod";

export const SCHEMA_VERSION = "1.0" as const;
export const Id = z.string().regex(/^[a-z]+_[a-z0-9_]{3,60}$/);
export const Sha256 = z.string().regex(/^[a-f0-9]{64}$/);
export const Locale = z.enum(["es", "en"]);
export const Platform = z.enum(["youtube", "instagram", "tiktok", "x"]);
export const Mode = z.enum(["source_clip", "zero_source"]);
export const Archetype = z.enum(["active_clip", "app_demo", "broll_kinetic", "hybrid"]);
export const UtcDate = z.iso.datetime({ offset: false });

/** Ruta relativa dentro de workspace/ o assets/. Sin "..", sin raíz ni unidad. */
export const AssetPath = z
  .string()
  .regex(/^(workspace|assets)\/[\w./-]+$/)
  .refine((p) => !p.split("/").includes(".."), "ruta fuera del espacio de trabajo");

/** X y otras redes enlazan también dominios sueltos, como "miapp.com". */
export const URL_LIKE = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|es|io|app|dev|net|org|ai|co|me|gg|ly|tv)\b)/i;

/** El texto hablado no puede llevar cifras ni símbolos: van escritos con palabras. */
export const SpokenText = z
  .string()
  .min(1)
  .max(600)
  .refine((t) => !/[0-9€$%&@#/\\]/.test(t), "normaliza cifras, símbolos y fechas a palabras");
