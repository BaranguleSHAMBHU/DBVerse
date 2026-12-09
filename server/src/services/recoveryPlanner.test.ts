import assert from 'node:assert/strict';
import { test } from 'node:test';
import { orderRecovery } from './recoveryPlanner.js';

test('recovery orders parents before children', () => {
  assert.deepEqual(
    orderRecovery([
      { id: 'payment', dependsOn: ['order'] },
      { id: 'order', dependsOn: ['customer'] },
      { id: 'customer', dependsOn: [] },
    ]),
    ['customer', 'order', 'payment']
  );
});

test('shared parent is restored only once', () => {
  const order = orderRecovery([
    { id: 'a', dependsOn: ['parent'] },
    { id: 'b', dependsOn: ['parent'] },
    { id: 'parent', dependsOn: [] },
  ]);
  assert.deepEqual(order, ['parent', 'a', 'b']);
});

test('recovery rejects a cycle', () => {
  assert.throws(
    () =>
      orderRecovery([
        { id: 'a', dependsOn: ['b'] },
        { id: 'b', dependsOn: ['a'] },
      ]),
    /Cyclic/
  );
});

test('recovery rejects a missing dependency', () => {
  assert.throws(() => orderRecovery([{ id: 'a', dependsOn: ['missing'] }]), /Missing/);
});

test('recovery rejects duplicate nodes', () => {
  assert.throws(
    () =>
      orderRecovery([
        { id: 'a', dependsOn: [] },
        { id: 'a', dependsOn: [] },
      ]),
    /Duplicate/
  );
});
