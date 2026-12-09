import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashPassword, verifyPassword } from './authCrypto.js';

test('password hashes use a random salt', async () => {
  const password = 'synthetic-test-password';
  const first = await hashPassword(password);
  const second = await hashPassword(password);
  assert.notEqual(first, second);
  assert.match(first, /^[a-f0-9]{32}:[a-f0-9]{128}$/);
  assert.ok(!first.includes(password));
});
test('correct password verifies', async () => {
  const password = 'synthetic-test-password';
  assert.equal(await verifyPassword(password, await hashPassword(password)), true);
});
test('incorrect password is rejected', async () => {
  const stored = await hashPassword('synthetic-test-password');
  assert.equal(await verifyPassword('wrong-test-password', stored), false);
});
test('malformed stored hash is rejected', async () => {
  assert.equal(await verifyPassword('test-password', 'not-a-password-hash'), false);
});
