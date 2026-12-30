import { inspectRepo } from "../campaign/inspect.js";

export async function inspect(target: string, root: string, print: (line: string) => void): Promise<number> {
  const { path, facts } = await inspectRepo(root, target);
  print(
    `${path}: ${facts.texts.length} texts, ${facts.colors.length} colours, ${facts.images.length} images`,
  );
  for (const { origin, reason, count } of facts.dropped)
    print(`warn  ${origin}: ${count} ${reason} text(s) left out`);
  return 0;
}
