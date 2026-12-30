import type { QAReport } from "@vs/contracts";

export type Check = QAReport["checks"][number];

type Result = { measured: Check["measured"]; expected: string; at?: number | null };

export const check = (
  id: Check["id"],
  passed: boolean,
  { measured, expected, at = null }: Result,
): Check => ({
  id,
  status: passed ? "pass" : "fail",
  measured,
  expected,
  at_sec: at,
});
