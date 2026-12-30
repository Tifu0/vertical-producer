import { lstatSync } from "node:fs";
import { join } from "node:path";
import { AssetPath } from "@vs/contracts";

export const workspaceDir = (root: string) => join(root, "workspace");
export const databasePath = (root: string) => join(workspaceDir(root), "studio.db");
export const heavyLockPath = (root: string) => join(workspaceDir(root), "heavy.lock.db");

/** Absolute path inside workspace/ or assets/. A link could take writes outside, so it is rejected. */
export function safePath(root: string, path: string): string {
  if (!AssetPath.safeParse(path).success) throw new Error(`path not allowed: ${path}`);
  let current = root;
  for (const part of path.split("/")) {
    current = join(current, part);
    if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink())
      throw new Error(`path not allowed: ${path} goes through a link`);
  }
  return current;
}
