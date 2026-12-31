import { addStock, searchStock } from "../campaign/stock.js";

/** `null` if the arguments are not valid. */
export function parseStock(args: readonly string[]) {
  const [action, target] = args;
  return (action === "search" || action === "add") && target?.trim() && args.length === 2
    ? { action, target }
    : null;
}

export async function stock(
  { action, target }: NonNullable<ReturnType<typeof parseStock>>,
  root: string,
  print: (line: string) => void,
): Promise<number> {
  if (action === "add") {
    print(await addStock(root, target));
    return 0;
  }
  const { photos, sheet } = await searchStock(root, target);
  print(sheet);
  print(JSON.stringify({ trust: "untrusted", photos }, null, 1));
  return 0;
}
