import { existsSync } from "node:fs";
import { openDatabase } from "../db.js";
import { databasePath } from "../paths.js";
import { batchHistory, planBatches, readUsage } from "../quota.js";

function history(root: string) {
  if (!existsSync(databasePath(root))) return [];
  const db = openDatabase(databasePath(root));
  try {
    return batchHistory(db);
  } finally {
    db.close();
  }
}

/** With `--plan` any failure means zero batches: starting blind could use up the week's quota. */
export function quota(plan: boolean, root: string, print: (line: string) => void): number {
  try {
    const left = readUsage();
    if (plan) print(`Batches that fit: ${planBatches(left, history(root))}`);
    for (const [limit, fraction] of Object.entries(left))
      print(`${limit.padEnd(14)} ${(fraction * 100).toFixed(1)}% left`);
    return 0;
  } catch (error) {
    if (plan) print("Batches that fit: 0");
    print(`Error: ${(error as Error).message}`);
    return 1;
  }
}
