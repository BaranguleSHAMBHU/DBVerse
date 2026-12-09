import test from 'node:test';
import assert from 'node:assert/strict';
import { diff, hash, verifyCommit, type Snapshot } from './engine.js';
const make = (rows: Record<string, string | null>[]): Snapshot => ({
  schema: 'public',
  tables: [
    {
      name: 'users',
      columns: [
        { name: 'id', type: 'integer', nullable: false, default: null },
        { name: 'name', type: 'text', nullable: true, default: null },
      ],
      primaryKey: ['id'],
      constraints: [],
      rows,
    },
  ],
});
test('row changes include inserts, updates, deletes', () => {
  const a = make([
    { id: '1', name: 'A' },
    { id: '2', name: 'B' },
  ]);
  const b = make([
    { id: '1', name: 'C' },
    { id: '3', name: 'D' },
  ]);
  assert.deepEqual(
    diff(a, b).map((c) => c.kind),
    ['UPDATE', 'DELETE', 'INSERT']
  );
  assert.deepEqual(diff(a, b)[0].fields, ['name']);
});
test('stable object hash', () => assert.equal(hash({ a: 1, b: 2 }), hash({ b: 2, a: 1 })));
test('unchanged data', () =>
  assert.equal(diff(make([{ id: '1', name: null }]), make([{ name: null, id: '1' }])).length, 0));
test('schema change', () => {
  const a = make([]),
    b = make([]);
  b.tables[0].columns.push({ name: 'city', type: 'text', nullable: true, default: null });
  assert.equal(diff(a, b)[0].kind, 'SCHEMA');
});

test('commit verification matches Sprint 1 encoding and rejects changes', () => {
  const snapshot = make([{ id: '1', name: 'A' }]),
    changes = diff(make([]), snapshot);
  const payload = {
    project: 'p',
    parent_id: null,
    message: 'baseline',
    author: 'Developer',
    created_at: '2026-12-08T00:00:00.000Z',
    snapshot,
    changes,
  };
  const c = {
    ...payload,
    id: hash(payload),
    project_id: 'p',
    created_at: new Date(payload.created_at),
  };
  assert.equal(verifyCommit(c), true);
  assert.equal(verifyCommit({ ...c, message: 'tampered' }), false);
  assert.equal(verifyCommit({ ...c, snapshot: make([]) }), false);
});
test('composite primary keys distinguish rows', () => {
  const a = make([
    { id: '1', name: 'Z' },
    { id: '1', name: 'A' },
  ]);
  a.tables[0].primaryKey = ['id', 'name'];
  const b = make([
    { id: '1', name: 'A' },
    { id: '1', name: 'B' },
  ]);
  b.tables[0].primaryKey = ['id', 'name'];
  assert.deepEqual(
    diff(a, b)
      .map((c) => c.kind)
      .sort(),
    ['DELETE', 'INSERT']
  );
});
