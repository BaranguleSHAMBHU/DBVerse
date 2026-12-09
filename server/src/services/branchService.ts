import type pg from 'pg';
import { createTargetPool, quoteIdentifier } from '../database/database.js';
import { hash } from '../engine.js';
import { getHead, insertBranch, listBranches } from '../repositories/metadataRepository.js';
import { branchDatabaseUrl, requireWorkspace, workspaceState } from './connectionService.js';
import { captureSnapshot } from './snapshotService.js';
import { resetClonedAuditHistory } from '../repositories/auditRepository.js';

async function requireCleanHead() {
  const { project } = requireWorkspace();
  const head = await getHead(project.id, workspaceState.activeBranch);
  if (!head) throw new Error('Create a baseline commit first.');
  if (hash(head.snapshot) !== hash(await captureSnapshot())) {
    throw new Error('Commit pending changes before using branch operations.');
  }
  return head;
}

export async function createBranch(input: unknown) {
  const { project, pool } = requireWorkspace();
  if (!workspaceState.demoWorkspace) {
    throw new Error('Branch creation is enabled only for the local sample database.');
  }
  const name = String(input ?? '').trim();
  if (!/^[a-z][a-z0-9_-]{0,39}$/.test(name) || name === 'main') {
    throw new Error(
      'Use 1–40 lowercase letters, digits, hyphens or underscores, starting with a letter.'
    );
  }
  const branches = await listBranches(project.id);
  if (branches.length >= 12) throw new Error('Branch limit reached (12 per workspace).');
  if (branches.some((branch) => branch.name === name)) throw new Error('Branch already exists.');
  const head = await requireCleanHead();
  const source = branches.find((branch) => branch.name === workspaceState.activeBranch);
  if (!source) throw new Error('Active branch not found.');

  const databaseName = 'dbv_' + hash([project.id, name]).slice(0, 32);
  const admin = createTargetPool(branchDatabaseUrl('postgres'));
  let cloned = false;
  let candidate: pg.Pool | null = null;
  try {
    // PostgreSQL template cloning requires the source to have no active sessions.
    await pool.end();
    workspaceState.target = createTargetPool(branchDatabaseUrl(source.database_name));
    await admin.query(
      `CREATE DATABASE ${quoteIdentifier(databaseName)} TEMPLATE ${quoteIdentifier(source.database_name)}`
    );
    cloned = true;
    candidate = createTargetPool(branchDatabaseUrl(databaseName));
    const snapshot = await captureSnapshot(candidate);
    if (hash(snapshot) !== hash(head.snapshot)) {
      throw new Error('Source changed during cloning; branch creation cancelled.');
    }
    await resetClonedAuditHistory(candidate);
    await insertBranch(project.id, name, databaseName, head.id);
    cloned = false;
    return { name, database: databaseName, head: head.id };
  } finally {
    if (candidate) await candidate.end();
    if (cloned) {
      await admin.query(`DROP DATABASE ${quoteIdentifier(databaseName)}`).catch((error) => {
        console.error('Unused clone cleanup failed:', error.message);
      });
    }
    await admin.end();
  }
}

export async function switchBranch(input: unknown) {
  const { project, pool } = requireWorkspace();
  if (!workspaceState.demoWorkspace) {
    throw new Error('Branch switching is enabled only for the local sample database.');
  }
  const name = String(input ?? '');
  if (name === workspaceState.activeBranch) return { branch: name };
  await requireCleanHead();
  const branch = (await listBranches(project.id)).find((item) => item.name === name);
  if (!branch) throw new Error('Branch does not exist.');
  const candidate = createTargetPool(branchDatabaseUrl(branch.database_name));
  try {
    await captureSnapshot(candidate);
  } catch (error) {
    await candidate.end();
    throw error;
  }
  workspaceState.target = candidate;
  workspaceState.activeBranch = name;
  await pool.end();
  return { branch: name, database: branch.database_name };
}
