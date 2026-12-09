import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeSnapshots, commonAncestor } from './mergeEngine.js';
import type { Snapshot, Row } from '../engine.js';

function snapshot(rows: Row[]): Snapshot {
  return {
    schema: 'public',
    tables: [
      {
        name: 'products',
        primaryKey: ['id'],
        constraints: [],
        columns: ['id', 'price', 'stock'].map((name) => ({
          name,
          type: 'integer',
          nullable: false,
          default: null,
        })),
        rows,
      },
    ],
  };
}
const row = (price = '4500', stock = '24', id = '1') => ({ id, price, stock });
const base = snapshot([row()]);
const rows = (s: Snapshot) => s.tables[0].rows;

test('independent column changes are merged', () => {
  const p = mergeSnapshots(base, snapshot([row('5000')]), snapshot([row('4500', '50')]));
  assert.deepEqual(rows(p.snapshot), [row('5000', '50')]);
  assert.equal(p.unresolved.length, 0);
});
test('same column conflict requires an explicit choice', () => {
  const target = snapshot([row('5000')]),
    source = snapshot([row('5500')]);
  const p = mergeSnapshots(base, target, source);
  assert.equal(p.unresolved.length, 1);
  assert.equal(p.conflicts[0].kind, 'column');
  assert.deepEqual(
    rows(mergeSnapshots(base, target, source, { [p.conflicts[0].id]: 'source' }).snapshot),
    [row('5500')]
  );
});
test('identical concurrent edits do not conflict', () => {
  const changed = snapshot([row('5000')]);
  assert.equal(mergeSnapshots(base, changed, changed).conflicts.length, 0);
});
test('delete versus update conflicts in both directions', () => {
  const deleted = snapshot([]),
    updated = snapshot([row('5000')]);
  assert.equal(mergeSnapshots(base, deleted, updated).conflicts[0].kind, 'delete-update');
  assert.equal(mergeSnapshots(base, updated, deleted).conflicts[0].kind, 'update-delete');
});
test('different inserts for the same key conflict', () => {
  assert.equal(
    mergeSnapshots(snapshot([]), snapshot([row()]), snapshot([row('5000')])).conflicts[0].kind,
    'insert-insert'
  );
});
test('independent inserts and unilateral deletes merge', () => {
  const p = mergeSnapshots(base, snapshot([]), snapshot([row(), row('300', '2', '2')]));
  assert.deepEqual(rows(p.snapshot), [row('300', '2', '2')]);
});
test('schema differences are rejected', () => {
  const changed = snapshot([row()]);
  changed.tables[0].constraints.push('different');
  assert.throws(() => mergeSnapshots(base, base, changed), /Schema changes/);
});
test('second parent participates in common ancestor discovery', () => {
  const nodes = [
    { id: 'a', parent_id: null },
    { id: 'b', parent_id: 'a' },
    { id: 'c', parent_id: 'a' },
    { id: 'm', parent_id: 'b', merge_parent_id: 'c' },
    { id: 'd', parent_id: 'c' },
  ];
  assert.equal(commonAncestor(nodes, 'm', 'd'), 'c');
});
test('ambiguous common ancestors are rejected', () => {
  const nodes = [
    { id: 'a', parent_id: null },
    { id: 'b', parent_id: 'a' },
    { id: 'c', parent_id: 'a' },
    { id: 'm', parent_id: 'b', merge_parent_id: 'c' },
    { id: 'n', parent_id: 'c', merge_parent_id: 'b' },
  ];
  assert.throws(() => commonAncestor(nodes, 'm', 'n'), /unambiguous/);
});

test('merge commit protects the second parent while preserving legacy hashes', async () => {
  const { commitHash, verifyCommit, hash } = await import('../engine.js');
  const payload = {
    project_id: 'p',
    parent_id: 'first',
    message: 'merge',
    author: 'dev',
    created_at: '2026-12-09T00:00:00.000Z',
    snapshot: base,
    changes: [],
  };
  const legacy = hash({
    project: 'p',
    parent_id: 'first',
    message: 'merge',
    author: 'dev',
    created_at: payload.created_at,
    snapshot: base,
    changes: [],
  });
  assert.equal(commitHash(payload), legacy);
  assert.equal(verifyCommit({ ...payload, id: legacy, merge_parent_id: null }), true);
  const merged = { ...payload, merge_parent_id: 'second' };
  const id = commitHash(merged);
  assert.equal(verifyCommit({ ...merged, id }), true);
  assert.equal(verifyCommit({ ...merged, id, merge_parent_id: 'tampered' }), false);
});
