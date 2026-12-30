import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { withHeavyLock } from "../src/lock.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "vs-lock-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

test("two processes cannot hold it at once, and killing the first releases it", async () => {
  const child = spawn(process.execPath, ["--import", "tsx", join(import.meta.dirname, "hold-lock.ts"), dir], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  const exited = once(child, "exit");
  try {
    await once(child.stdout, "data");
    await expect(withHeavyLock(dir, () => "no")).rejects.toThrow("another heavy job");
  } finally {
    child.kill("SIGKILL");
    await exited;
  }
  expect(await withHeavyLock(dir, () => "yes")).toBe("yes");
}, 30_000);

test("a failing job releases the lock", async () => {
  await expect(
    withHeavyLock(dir, () => {
      throw new Error("broken");
    }),
  ).rejects.toThrow("broken");
  expect(await withHeavyLock(dir, () => 1)).toBe(1);
});
