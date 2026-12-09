import { canonical, key, type Row, type Snapshot } from '../engine.js';

export type Choice = 'target' | 'source';
export interface MergeConflict {
  id: string;
  table: string;
  key: string;
  field: string | null;
  kind: 'insert-insert' | 'delete-update' | 'update-delete' | 'column';
  base: Row | string | null;
  target: Row | string | null;
  source: Row | string | null;
}
export interface AncestryNode {
  id: string;
  parent_id: string | null;
  merge_parent_id?: string | null;
}

const equal = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const schemaOf = (snapshot: Snapshot) => ({
  schema: snapshot.schema,
  tables: snapshot.tables.map(({ rows: _rows, ...definition }) => definition),
});

/** Find the unique maximal common ancestor in the commit DAG. */
export function commonAncestor(nodes: AncestryNode[], target: string, source: string): string {
  const graph = new Map(nodes.map((node) => [node.id, node]));
  function ancestors(id: string): Set<string> {
    const seen = new Set<string>();
    const stack = [id];
    while (stack.length) {
      const current = stack.pop()!;
      if (seen.has(current)) continue;
      const node = graph.get(current);
      if (!node) throw new Error('Missing commit ancestor.');
      seen.add(current);
      if (node.parent_id) stack.push(node.parent_id);
      if (node.merge_parent_id) stack.push(node.merge_parent_id);
    }
    return seen;
  }
  const left = ancestors(target);
  const right = ancestors(source);
  const common = new Set([...left].filter((id) => right.has(id)));
  // A common node's parents are common too. Removing them leaves maximal common nodes.
  const nonMaximal = new Set<string>();
  for (const id of common) {
    const node = graph.get(id)!;
    if (node.parent_id) nonMaximal.add(node.parent_id);
    if (node.merge_parent_id) nonMaximal.add(node.merge_parent_id);
  }
  const bases = [...common].filter((id) => !nonMaximal.has(id));
  if (bases.length !== 1) throw new Error('Merge requires one unambiguous common ancestor.');
  return bases[0];
}

/** Merge identical-schema snapshots. Conflicts are never silently resolved for application. */
export function mergeSnapshots(
  base: Snapshot,
  target: Snapshot,
  source: Snapshot,
  choices: Record<string, Choice> = {}
) {
  if (!equal(schemaOf(base), schemaOf(target)) || !equal(schemaOf(base), schemaOf(source))) {
    throw new Error(
      'Schema changes cannot be merged in this release. Use branches with identical schemas.'
    );
  }
  const conflicts: MergeConflict[] = [];
  const unresolved: string[] = [];
  function decide<T extends Row | string | null>(conflict: MergeConflict, left: T, right: T): T {
    conflicts.push(conflict);
    const choice = Object.hasOwn(choices, conflict.id) ? choices[conflict.id] : undefined;
    if (!choice) unresolved.push(conflict.id);
    return choice === 'source' ? right : left;
  }
  const tables = base.tables.map((table, index) => {
    const maps = [table, target.tables[index], source.tables[index]].map(
      (t) => new Map(t.rows.map((row) => [key(row, t.primaryKey), row]))
    );
    const keys = [...new Set(maps.flatMap((m) => [...m.keys()]))].sort();
    const rows: Row[] = [];
    for (const rowKey of keys) {
      const [b, t, s] = maps.map((m) => m.get(rowKey) ?? null);
      let result: Row | null;
      if (equal(t, s) || equal(b, s)) result = t;
      else if (equal(b, t)) result = s;
      else if (!b || !t || !s) {
        result = decide(
          {
            id: JSON.stringify([table.name, rowKey, null]),
            table: table.name,
            key: rowKey,
            field: null,
            kind: !b ? 'insert-insert' : !t ? 'delete-update' : 'update-delete',
            base: b,
            target: t,
            source: s,
          },
          t,
          s
        );
      } else {
        result = Object.fromEntries(
          table.columns.map(({ name }) => {
            const bv = b[name],
              tv = t[name],
              sv = s[name];
            const value =
              tv === sv || bv === sv
                ? tv
                : bv === tv
                  ? sv
                  : decide(
                      {
                        id: JSON.stringify([table.name, rowKey, name]),
                        table: table.name,
                        key: rowKey,
                        field: name,
                        kind: 'column',
                        base: bv,
                        target: tv,
                        source: sv,
                      },
                      tv,
                      sv
                    );
            return [name, value];
          })
        );
      }
      if (result !== null) rows.push(result);
    }
    return { ...table, rows };
  });
  const known = new Set(conflicts.map((c) => c.id));
  if (Object.keys(choices).some((id) => !known.has(id)))
    throw new Error('Unknown conflict selection. Refresh the preview.');
  return { snapshot: { schema: base.schema, tables }, conflicts, unresolved };
}
