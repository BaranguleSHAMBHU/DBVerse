import { metadataPool } from '../database/database.js';
import { diff, hash, verifyCommit } from '../engine.js';
import {
  getHead,
  getSnapshots,
  insertCommit,
  listBranches,
  listCommitRecords,
  type CommitRecord,
} from '../repositories/metadataRepository.js';
import { requireWorkspace, workspaceState } from './connectionService.js';
import { captureSnapshot } from './snapshotService.js';

export async function createCommit(input: { message?: unknown; author?: unknown }) {
  const message = String(input.message ?? '').trim();
  const author = String(input.author ?? 'Developer').trim();
  if (!message || message.length > 200 || !author || author.length > 100) {
    throw new Error('Enter a commit message (1–200 characters) and author.');
  }

  const { project } = requireWorkspace();
  const branch = workspaceState.activeBranch;
  const client = await metadataPool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [project.id]);
    const previous = await getHead(project.id, branch, client);
    const snapshot = await captureSnapshot();
    const changes = previous ? diff(previous.snapshot, snapshot) : [];
    if (previous && hash(previous.snapshot) === hash(snapshot)) {
      throw new Error('No changes to commit.');
    }

    const createdAt = new Date().toISOString();
    const parentId = previous?.id ?? null;
    // Preserve the original hash payload so historical commits remain verifiable.
    const id = hash({
      project: project.id,
      parent_id: parentId,
      message,
      author,
      created_at: createdAt,
      snapshot,
      changes,
    });
    const summary = { INSERT: 0, UPDATE: 0, DELETE: 0, SCHEMA: 0 };
    for (const change of changes) summary[change.kind]++;

    const commit: CommitRecord = {
      id,
      project_id: project.id,
      parent_id: parentId,
      message,
      author,
      created_at: createdAt,
      snapshot,
      changes,
      summary,
    };
    await insertCommit(client, commit, branch);
    await client.query('COMMIT');
    return { id };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function compareVersions(from: unknown, to: unknown) {
  const { project } = requireWorkspace();
  const records = await getSnapshots(project.id, [String(from), String(to)]);
  const base = records.find((record) => record.id === from);
  const destination = records.find((record) => record.id === to);
  if (!base || !destination) throw new Error('Select two valid commits.');
  return { changes: diff(base.snapshot, destination.snapshot) };
}

export async function verifyHistory() {
  const { project } = requireWorkspace();
  const records = await listCommitRecords(project.id);
  const seen = new Set<string>();
  const failures: string[] = [];
  for (const record of records) {
    if (
      !verifyCommit(record) ||
      (record.parent_id !== null && !seen.has(record.parent_id)) ||
      (record.merge_parent_id != null &&
        (!seen.has(record.merge_parent_id) || record.merge_parent_id === record.parent_id))
    ) {
      failures.push(record.id);
    }
    seen.add(record.id);
  }
  for (const branch of await listBranches(project.id)) {
    if (branch.head_id && !seen.has(branch.head_id)) failures.push('Branch: ' + branch.name);
  }
  return { checked: records.length, valid: failures.length === 0, failures };
}
