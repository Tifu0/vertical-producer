import { spawnSync } from "node:child_process";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

/** Part never spent, so Germán always has quota left for his own work. */
const RESERVE = 0.25;
const RECENT = 5;
/** Until there are five real batches: five jobs like the one measured in S2-01, at 1% each. */
const ASSUMED_COST = 0.05;

const Fraction = z.number().min(0).max(1);
/** What is left of each limit of `agy`. Either one can run out first. */
const Fractions = z.strictObject({ "gemini-weekly": Fraction, "gemini-5h": Fraction });
export type Fractions = z.infer<typeof Fractions>;

/** Format of `content_batches.quota_json`. */
const BatchQuota = z.strictObject({ before: Fractions, after: Fractions });
type BatchQuota = z.infer<typeof BatchQuota>;

const Usage = z.object({
  status: z.literal("SUCCESS"),
  command: z.object({
    data: z.object({
      groups: z.array(
        z.object({ buckets: z.array(z.object({ id: z.string(), remaining_fraction: z.number() })) }),
      ),
    }),
  }),
});

export function parseUsage(output: string): Fractions {
  try {
    const { groups } = Usage.parse(JSON.parse(output)).command.data;
    const all = groups.flatMap((g) => g.buckets.map((b) => [b.id, b.remaining_fraction] as const));
    return Fractions.parse(Object.fromEntries(all.filter(([id]) => Object.hasOwn(Fractions.shape, id))));
  } catch {
    throw new Error("the output of agy usage has an unknown format");
  }
}

/** Reading it spends no quota. */
export function readUsage(): Fractions {
  const { error, stdout } = spawnSync("agy", ["usage", "--json"], {
    encoding: "utf8",
    timeout: 60_000,
    windowsHide: true,
  });
  if (error) throw new Error(`agy usage could not run: ${error.message}`);
  return parseUsage(stdout);
}

/** From the most recent to the oldest. */
export function batchHistory(db: DatabaseSync): BatchQuota[] {
  return db
    .prepare(
      // Until a batch ends, it only has the limits from before.
      "SELECT quota_json FROM content_batches WHERE quota_json ->> '$.after' IS NOT NULL ORDER BY created_at DESC",
    )
    .all()
    .map((row) => BatchQuota.parse(JSON.parse(String(row.quota_json))));
}

/** How many batches fit without touching the reserve of any limit. `history`, most recent first. */
export function planBatches(left: Fractions, history: readonly BatchQuota[]): number {
  const limits = Object.keys(Fractions.shape) as (keyof Fractions)[];
  const fits = limits.map((limit) => {
    // Renewed limits (negative) and batches where agy was not used (zero) give no usable cost sample.
    const costs = history
      .map(({ before, after }) => before[limit] - after[limit])
      .filter((cost) => cost > 0)
      .slice(0, RECENT);
    while (costs.length < RECENT) costs.push(ASSUMED_COST);
    const median = costs.sort((a, b) => a - b)[Math.floor(RECENT / 2)] ?? ASSUMED_COST;
    // A batch that seems free is only below the resolution of the reading. The margin absorbs binary rounding.
    return Math.floor((left[limit] - RESERVE) / Math.max(median, 0.001) + 1e-9);
  });
  return Math.max(0, Math.min(...fits));
}
