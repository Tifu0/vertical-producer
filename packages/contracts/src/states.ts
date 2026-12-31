export const BATCH = {
  generating: ["in_review", "discarded"],
  in_review: ["generating", "approved", "discarded"],
  approved: [],
  discarded: [],
} as const;

export const VARIANT = {
  draft: ["qa_failed", "ready_review", "winner", "rejected"],
  qa_failed: ["draft", "rejected"],
  /** Back to draft only while the batch is generating: nobody has reviewed it yet. */
  ready_review: ["draft", "superseded", "rejected", "winner"],
  superseded: [],
  rejected: [],
  winner: [],
} as const;

export const JOB = {
  queued: ["preparing", "manual_pending", "cancelled", "failed"],
  preparing: ["processing", "queued", "needs_check", "manual_pending", "failed", "cancelled"],
  processing: ["publishing", "published", "inbox_sent", "queued", "needs_check", "failed", "cancelled"],
  publishing: ["published", "needs_check", "processing", "failed"],
  inbox_sent: ["published", "failed"],
  manual_pending: ["published", "cancelled"],
  needs_check: ["published", "queued", "manual_pending", "failed"],
  failed: ["queued", "manual_pending"],
  published: [],
  cancelled: [],
} as const;

type Machine = Readonly<Record<string, readonly string[]>>;
export function assertTransition(m: Machine, from: string, to: string): void {
  if (!m[from]?.includes(to)) throw new Error(`transition not allowed: ${from} -> ${to}`);
}

export const MAX_ATTEMPTS = 6;
/** 1, 2, 4, 8, 16 min… capped at 1 h, with ±20% jitter. `rnd` in [0,1). */
export function backoffMs(attempt: number, rnd: number): number {
  return Math.round(Math.min(60_000 * 2 ** (attempt - 1), 3_600_000) * (0.8 + 0.4 * rnd));
}
