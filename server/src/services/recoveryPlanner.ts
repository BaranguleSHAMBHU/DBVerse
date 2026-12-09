export interface RecoveryNode {
  id: string;
  dependsOn: string[];
}

/** Return a deterministic parent-before-child order, or reject an unsafe graph. */
export function orderRecovery(nodes: RecoveryNode[]): string[] {
  const graph = new Map(nodes.map((node) => [node.id, node]));
  if (graph.size !== nodes.length) throw new Error('Duplicate recovery node.');
  const visiting = new Set<string>();
  const complete = new Set<string>();
  const order: string[] = [];

  function visit(id: string): void {
    if (complete.has(id)) return;
    if (visiting.has(id)) throw new Error('Cyclic recovery dependencies are unsupported.');
    const node = graph.get(id);
    if (!node) throw new Error(`Missing recovery dependency: ${id}.`);
    visiting.add(id);
    for (const parent of [...node.dependsOn].sort()) visit(parent);
    visiting.delete(id);
    complete.add(id);
    order.push(id);
  }

  for (const id of [...graph.keys()].sort()) visit(id);
  return order;
}
