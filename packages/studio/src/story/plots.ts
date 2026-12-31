import { existsSync } from "node:fs";
import type { VariantManifest } from "@vs/contracts";
import { openDatabase } from "../db.js";
import { databasePath } from "../paths.js";

/** Share of words in common from which two texts tell the same thing. Provisional: tune it with real stories. */
const SAME = 0.5;

/** Words that carry meaning. Articles and prepositions would make any two sentences look alike. */
const keywords = (text: string) =>
  new Set(
    text
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .match(/\p{L}{4,}/gu),
  );

/** Overlap over the shorter text: adding detail to a plot does not make it another plot. */
function alike(a: string, b: string): boolean {
  const [one, two] = [keywords(a), keywords(b)];
  const smallest = Math.min(one.size, two.size);
  return smallest > 0 && [...one].filter((word) => two.has(word)).length / smallest >= SAME;
}

type Plot = { premise: string; ending: string };

/** The same premise with another ending is another story, and so is the reverse. */
export const samePlot = (a: Plot, b: Plot): boolean =>
  alike(a.premise, b.premise) && alike(a.ending, b.ending);

/** The approved story whose premise and ending this one repeats. YouTube does not monetize that. */
export function repeatedPlot(root: string, manifest: VariantManifest): string | null {
  const { story } = manifest;
  if (!story || !existsSync(databasePath(root))) return null;
  const db = openDatabase(databasePath(root));
  try {
    const approved = db
      .prepare(
        `SELECT id, manifest_json ->> '$.story.premise' AS premise, manifest_json ->> '$.story.ending' AS ending
         FROM variants
         WHERE status = 'winner' AND manifest_json ->> '$.mode' = 'story' AND id NOT IN (?, ?)`,
      )
      .all(manifest.variant_id, manifest.derived_from ?? "");
    const twin = approved.find((old) =>
      samePlot({ premise: String(old.premise), ending: String(old.ending) }, story),
    );
    return twin ? String(twin.id) : null;
  } finally {
    db.close();
  }
}
