import { createHash } from 'node:crypto';
export type Row = Record<string, string | null>;
export type Column = {
  name: string;
  type: string;
  nullable: boolean;
  default: string | null;
};
export type Table = {
  name: string;
  columns: Column[];
  primaryKey: string[];
  constraints: string[];
  rows: Row[];
};
export type Snapshot = {
  schema: string;
  tables: Table[];
};
export type Change = {
  kind: 'INSERT' | 'UPDATE' | 'DELETE' | 'SCHEMA';
  table: string;
  key: string;
  before: unknown;
  after: unknown;
  fields: string[];
};
export function canonical(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  const o = v as Record<string, unknown>;
  return (
    '{' +
    Object.keys(o)
      .sort()
      .map((k) => JSON.stringify(k) + ':' + canonical(o[k]))
      .join(',') +
    '}'
  );
}
export const hash = (v: unknown) => createHash('sha256').update(canonical(v)).digest('hex');
export const key = (r: Row, pk: string[]) => canonical(pk.map((k) => r[k]));
const meta = (t: Table) => ({
  columns: t.columns,
  primaryKey: t.primaryKey,
  constraints: t.constraints,
});
export function diff(a: Snapshot, b: Snapshot): Change[] {
  const left = new Map(a.tables.map((t) => [t.name, t])),
    right = new Map(b.tables.map((t) => [t.name, t]));
  const out: Change[] = [];
  for (const name of [...new Set([...left.keys(), ...right.keys()])].sort()) {
    const x = left.get(name),
      y = right.get(name);
    if (!x || !y) {
      out.push({
        kind: 'SCHEMA',
        table: name,
        key: 'table',
        before: x ? meta(x) : null,
        after: y ? meta(y) : null,
        fields: [],
      });
    } else if (canonical(meta(x)) !== canonical(meta(y))) {
      out.push({
        kind: 'SCHEMA',
        table: name,
        key: 'definition',
        before: meta(x),
        after: meta(y),
        fields: [],
      });
    }
    if (x && y && canonical(x.primaryKey) !== canonical(y.primaryKey)) continue; // identity is not comparable
    const l = new Map((x?.rows ?? []).map((r) => [key(r, x!.primaryKey), r]));
    const r = new Map((y?.rows ?? []).map((r) => [key(r, y!.primaryKey), r]));
    for (const k of [...new Set([...l.keys(), ...r.keys()])].sort()) {
      const before = l.get(k),
        after = r.get(k);
      if (before && after && canonical(before) === canonical(after)) continue;
      const fields = [
        ...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]),
      ].filter((f) => before?.[f] !== after?.[f]);
      out.push({
        kind: !before ? 'INSERT' : !after ? 'DELETE' : 'UPDATE',
        table: name,
        key: k,
        before: before ?? null,
        after: after ?? null,
        fields,
      });
    }
  }
  return out;
}
// Older commits omit the second parent from their hash payload.
export interface CommitHashInput {
  project_id: string;
  parent_id: string | null;
  merge_parent_id?: string | null;
  message: string;
  author: string;
  created_at: string | Date;
  snapshot: Snapshot;
  changes: Change[];
}
export function commitHash(c: CommitHashInput): string {
  return hash({
    project: c.project_id,
    parent_id: c.parent_id,
    ...(c.merge_parent_id ? { merge_parent_id: c.merge_parent_id } : {}),
    message: c.message,
    author: c.author,
    created_at: new Date(c.created_at).toISOString(),
    snapshot: c.snapshot,
    changes: c.changes,
  });
}
export function verifyCommit(
  c: CommitHashInput & {
    id: string;
  }
): boolean {
  return c.id === commitHash(c);
}
