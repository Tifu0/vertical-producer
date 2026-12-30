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

test("dos procesos no lo obtienen a la vez, y matar al primero lo libera", async () => {
  const child = spawn(process.execPath, ["--import", "tsx", join(import.meta.dirname, "hold-lock.ts"), dir], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  const exited = once(child, "exit");
  try {
    await once(child.stdout, "data");
    await expect(withHeavyLock(dir, () => "no")).rejects.toThrow("otro trabajo pesado");
  } finally {
    child.kill("SIGKILL");
    await exited;
  }
  expect(await withHeavyLock(dir, () => "sí")).toBe("sí");
}, 30_000);

test("un trabajo que falla libera el bloqueo", async () => {
  await expect(
    withHeavyLock(dir, () => {
      throw new Error("roto");
    }),
  ).rejects.toThrow("roto");
  expect(await withHeavyLock(dir, () => 1)).toBe(1);
});
