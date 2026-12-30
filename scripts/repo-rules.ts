/** Reglas del repositorio que ninguna herramienta estándar comprueba. */
export type TrackedFile = { path: string; text: string };

const FORBIDDEN_PATHS = /^(workspace\/|.*\.env(\..*)?$|.*\.(mp4|mov|mkv|gguf|safetensors|db)$)/;
const TASK_ID = /\bS[1-4]-\d{2}\b/;

export function violations(files: readonly TrackedFile[]): string[] {
  const found: string[] = [];
  for (const { path, text } of files) {
    if (FORBIDDEN_PATHS.test(path)) found.push(`${path}: no debe estar en Git`);
    if (!/\.(ts|js|mjs|py)$/.test(path)) continue;
    text.split("\n").forEach((line, i) => {
      if (/(\/\/|#|\*)\s*(TODO|FIXME)\b/.test(line) && !TASK_ID.test(line))
        found.push(`${path}:${i + 1}: TODO sin número de tarea`);
      if (/@ts-(ignore|nocheck)\b/.test(line) && !path.startsWith("scripts/repo-rules"))
        found.push(`${path}:${i + 1}: usa @ts-expect-error con el motivo`);
    });
  }
  return found;
}
