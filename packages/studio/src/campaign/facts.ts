import type { ProductFacts } from "@vs/contracts";
import { sanitize, screen } from "../sanitize.js";

type Reason = ProductFacts["dropped"][number]["reason"];
const MAX_BYTES = 40_000;
const GENERIC_FONT =
  /^(var|serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-.*|inherit|initial|unset|-apple-system|blinkmacsystemfont|emoji|math)$/i;

/** Only door to `product_facts.json`: whatever goes in is cleaned, and what looks hostile is counted, not copied. */
export function factCollector(source: ProductFacts["source"]) {
  const texts = new Map<string, string>();
  const drops = new Map<string, ProductFacts["dropped"][number]>();

  const drop = (origin: string, reason: Reason, count = 1) => {
    if (count === 0) return;
    const key = `${reason} ${origin}`;
    drops.set(key, { origin, reason, count: count + (drops.get(key)?.count ?? 0) });
  };
  /** A file name is also third-party text. */
  const label = (path: string) => {
    const name = sanitize(path).replace(/[^\p{L}\p{N}./:_-]+/gu, "_");
    return screen(name.replace(/[_./-]+/g, " ")) ? "(name withheld)" : name.slice(-120);
  };
  const clean = (raw: unknown, path: string, max: number): string | null => {
    if (typeof raw !== "string") return null;
    const text = sanitize(raw).replace(/\s+/g, " ").trim();
    if ((text.match(/\p{L}/gu)?.length ?? 0) < 3) return null;
    const reason = screen(text);
    if (reason) drop(label(path), reason);
    return reason ? null : text.slice(0, max).trim();
  };

  return {
    clean,
    label,
    hidden: (path: string, count: number) => drop(label(path), "hidden", count),
    text: (raw: string, path: string) => {
      const text = clean(raw, path, 400);
      if (text && !texts.has(text)) texts.set(text, label(path));
    },
    /** Closes the file under 40 KB. The last texts, the deepest in the app, are the ones that do not fit. */
    finish: (
      rest: Pick<ProductFacts, "name" | "description" | "colors" | "fonts" | "images">,
    ): ProductFacts => {
      const facts: ProductFacts = {
        schema_version: "1.0",
        trust: "untrusted",
        source,
        ...rest,
        texts: [...texts].map(([text, origin]) => ({ text, origin })),
        dropped: [...drops.values()].slice(0, 40),
      };
      while (facts.texts.length > 0 && Buffer.byteLength(toJson(facts)) >= MAX_BYTES) facts.texts.pop();
      return facts;
    },
  };
}
export type FactCollector = ReturnType<typeof factCollector>;

export const toJson = (facts: ProductFacts) => `${JSON.stringify(facts, null, 2)}\n`;

const byFrequency = (values: readonly string[]) => {
  const count = new Map<string, number>();
  for (const value of values) count.set(value, (count.get(value) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1]).map(([value]) => value);
};

/** Colours and fonts of a style sheet. The ones the app names, such as `--primary`, come first. */
export function brandStyles(css: string): Pick<ProductFacts, "colors" | "fonts"> {
  const color = "#[0-9a-f]{3,8}\\b|(?:rgb|hsl|oklch)a?\\([\\d.,%/ deg-]{5,50}\\)";
  const names = new Map<string, string>();
  for (const [, name = "", value = ""] of css.matchAll(
    new RegExp(`--([a-z][\\w-]{0,38})\\s*:\\s*(${color})`, "gi"),
  ))
    if (!names.has(value.toLowerCase()) && !screen(name.replace(/[_-]+/g, " ")))
      names.set(value.toLowerCase(), name);
  const used = byFrequency([...css.matchAll(new RegExp(color, "gi"))].map(([value]) => value.toLowerCase()));
  const families = [...css.matchAll(/font-family\s*:\s*["']?([a-z][\w -]{1,39})/gi)]
    .map(([, family = ""]) => family.trim())
    .filter((family) => !GENERIC_FONT.test(family) && !screen(family));
  return {
    colors: [...names.keys(), ...used.filter((value) => !names.has(value))]
      .slice(0, 16)
      .map((value) => ({ value, name: names.get(value) ?? null })),
    fonts: byFrequency(families).slice(0, 8),
  };
}
