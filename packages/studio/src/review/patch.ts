import type { ReviewPatch, VariantManifest } from "@vs/contracts";
import { readManifest } from "../qa/content.js";

type Node = Record<string, unknown>;
type Op = ReviewPatch["ops"][number];

/** One operation, on a copy. The contract has already limited the paths; here only their existence is checked. */
function applyOp(root: Node, op: Op): void {
  const keys = op.path.slice(1).split("/");
  const last = keys.pop() ?? "";
  const fail = () => new Error(`${op.comment_id}: ${op.path} does not exist`);
  let node = root;
  for (const key of keys) {
    const next = Object.hasOwn(node, key) ? node[key] : undefined;
    if (typeof next !== "object" || next === null) throw fail();
    node = next as Node;
  }
  if (Array.isArray(node)) {
    const at = last === "-" ? node.length : Number(last);
    if (op.op === "add" ? at > node.length : at >= node.length) throw fail();
    if (op.op === "add") node.splice(at, 0, op.value);
    else if (op.op === "replace") node[at] = op.value;
    else node.splice(at, 1);
    return;
  }
  // An optional field may be absent and still be replaced: the contract knows it, the operation does not.
  if (op.op === "remove" && !Object.hasOwn(node, last)) throw fail();
  if (op.op === "remove") delete node[last];
  else node[last] = op.value;
}

/** `var_x_1` and `var_x_1_v2` are versions of the same variant. */
const nextId = (id: string, version: number) => `${id.replace(/_v\d+$/, "")}_v${version}`;

/** In order and all or nothing. Whether the result is valid is decided later, as with any other manifest. */
export function applyOps(manifest: VariantManifest, ops: readonly Op[]): VariantManifest {
  const next = structuredClone(manifest);
  for (const op of ops) applyOp(next as unknown as Node, op);
  return readManifest(next);
}

/** The next version of a manifest. */
export function applyPatch(manifest: VariantManifest, ops: readonly Op[]): VariantManifest {
  const version = manifest.version + 1;
  return applyOps({ ...manifest, version, variant_id: nextId(manifest.variant_id, version) }, ops);
}
