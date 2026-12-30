import { join } from "node:path";

export const workspaceDir = (root: string) => join(root, "workspace");
export const databasePath = (root: string) => join(workspaceDir(root), "studio.db");
