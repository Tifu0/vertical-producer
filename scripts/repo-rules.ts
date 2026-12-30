/** Repository rules that no standard tool checks. */
export type TrackedFile = { path: string; text: string };

const FORBIDDEN_PATHS = /^(workspace\/|.*\.env(\..*)?$|.*\.(mp4|mov|mkv|gguf|safetensors|db)$)/;
const TASK_ID = /\bS[1-4]-\d{2}\b/;

export function violations(files: readonly TrackedFile[]): string[] {
  const found: string[] = [];
  for (const { path, text } of files) {
    if (FORBIDDEN_PATHS.test(path)) found.push(`${path}: must not be in Git`);
    if (!/\.(ts|js|mjs|py)$/.test(path)) continue;
    text.split("\n").forEach((line, i) => {
      if (/(\/\/|#|\*)\s*(TODO|FIXME)\b/.test(line) && !TASK_ID.test(line))
        found.push(`${path}:${i + 1}: TODO without a task number`);
      if (/@ts-(ignore|nocheck)\b/.test(line) && !path.startsWith("scripts/repo-rules"))
        found.push(`${path}:${i + 1}: use @ts-expect-error with the reason`);
    });
  }
  return found;
}
