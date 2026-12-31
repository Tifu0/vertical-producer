import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { assertFreeDisk, isLockHeld, withHeavyLock } from "../src/lock.js";

const GB = 1024 ** 3;
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "vs-lock-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

test("two processes cannot hold it at once, and killing the first releases it", async () => {
  expect(isLockHeld(dir)).toBe(false);
  expect(existsSync(join(dir, "workspace"))).toBe(false);
  const child = spawn(process.execPath, ["--import", "tsx", join(import.meta.dirname, "hold-lock.ts"), dir], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  const exited = once(child, "exit");
  try {
    await once(child.stdout, "data");
    expect(isLockHeld(dir)).toBe(true);
    await expect(withHeavyLock(dir, () => "no")).rejects.toThrow("another heavy job");
  } finally {
    child.kill("SIGKILL");
    await exited;
  }
  expect(isLockHeld(dir)).toBe(false);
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

test("heavy jobs refuse to start with less than 10 GB free on disk", () => {
  expect(() => assertFreeDisk(dir, 9 * GB)).toThrow(/10 GB free/);
  expect(() => assertFreeDisk(dir, 10 * GB)).not.toThrow();
});
