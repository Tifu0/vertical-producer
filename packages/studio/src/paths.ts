import { lstatSync } from "node:fs";
import { join } from "node:path";
import { AssetPath } from "@vs/contracts";

export const workspaceDir = (root: string) => join(root, "workspace");
export const databasePath = (root: string) => join(workspaceDir(root), "studio.db");
export const heavyLockPath = (root: string) => join(workspaceDir(root), "heavy.lock.db");

/** Ruta absoluta dentro de workspace/ o assets/. Un enlace podría sacar la escritura fuera, así que se rechaza. */
export function safePath(root: string, path: string): string {
  if (!AssetPath.safeParse(path).success) throw new Error(`ruta no permitida: ${path}`);
  let current = root;
  for (const part of path.split("/")) {
    current = join(current, part);
    if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink())
      throw new Error(`ruta no permitida: ${path} pasa por un enlace`);
  }
  return current;
}
