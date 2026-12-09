import type pg from 'pg';
import { metadataPool, quoteIdentifier } from '../database/database.js';
import {
  commitHash,
  diff,
  hash,
  verifyCommit,
  type Row,
  type Snapshot,
  type Change,
} from '../engine.js';
import { getHead, insertCommit, type CommitRecord } from '../repositories/metadataRepository.js';
import { describeTable, foreignKeys } from '../repositories/recoveryRepository.js';
import { requireWorkspace, workspaceState } from './connectionService.js';
import { captureSnapshotWithClient } from './snapshotService.js';
import { orderRecovery } from './recoveryPlanner.js';
import { commonAncestor, mergeSnapshots, type Choice } from './mergeEngine.js';

interface MergeRequest {
  source?: unknown;
  target?: unknown;
  choices?: unknown;
  token?: unknown;
  message?: unknown;
  author?: unknown;
}
const qualified = (table: string) => `public.${quoteIdentifier(table)}`;
const MAX_CHANGES = 500;
const MAX_CONFLICTS = 100;

function readChoices(input: unknown): Record<string, Choice> {
  if (input === undefined) return {};
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('Invalid conflict choices.');
  const entries = Object.entries(input);
  if (entries.length > MAX_CONFLICTS || entries.some(([, v]) => v !== 'target' && v !== 'source')) {
    throw new Error('Invalid conflict choices.');
  }
  return Object.fromEntries(entries) as Record<string, Choice>;
}

async function lockTables(client: pg.PoolClient) {
  const names = await client.query<{ name: string }>(`
    SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p') ORDER BY c.relname`);
  for (const { name } of names.rows)
    await client.query(`LOCK TABLE ONLY ${qualified(name)} IN SHARE ROW EXCLUSIVE MODE`);
  return names.rows.map((r) => r.name);
}

async function applyChanges(client: pg.PoolClient, current: Snapshot, changes: Change[]) {
  const changed = new Set(changes.map((c) => c.table));
  // Refuse effects outside the snapshot's public-schema scope.
  const outside = await client.query<{ found: boolean }>(`
    SELECT EXISTS(SELECT 1 FROM pg_constraint p JOIN pg_class a ON a.oid=p.conrelid
      JOIN pg_class b ON b.oid=p.confrelid JOIN pg_namespace na ON na.oid=a.relnamespace
      JOIN pg_namespace nb ON nb.oid=b.relnamespace WHERE p.contype='f'
      AND ((na.nspname='public' AND nb.nspname<>'public') OR (nb.nspname='public' AND na.nspname<>'public'))) AS found`);
  if (outside.rows[0].found)
    throw new Error('Cross-schema foreign keys are not supported by merge.');
  const graph: { id: string; dependsOn: string[] }[] = [];
  // Check all tables for unsupported triggers, partitions and generated columns.
  for (const table of current.tables) {
    const def = await describeTable(client, table.name);
    if (!changed.has(table.name)) continue;
    const parents = await foreignKeys(client, def.oid);
    graph.push({
      id: table.name,
      dependsOn: [
        ...new Set(
          parents.filter((fk) => changed.has(fk.parent_table)).map((fk) => fk.parent_table)
        ),
      ],
    });
    // Explicitly inserted identity/sequence keys are not reconciled by this release.
    if (changes.some((c) => c.table === table.name && c.kind === 'INSERT')) {
      const generated = await client.query<{ found: boolean }>(
        `SELECT EXISTS (
        SELECT 1 FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
        WHERE a.attrelid=$1::oid AND a.attnum>0 AND NOT a.attisdropped
        AND (a.attidentity<>'' OR coalesce(pg_get_expr(d.adbin,d.adrelid),'') LIKE 'nextval(%')) AS found`,
        [def.oid]
      );
      if (generated.rows[0].found)
        throw new Error(`Sequence/identity inserts are unsupported: ${table.name}.`);
    }
  }
  const order = orderRecovery(graph);
  const rank = new Map(order.map((name, index) => [name, index]));
  const sorted = [...changes].sort((a, b) => {
    const phase = { DELETE: 0, INSERT: 1, UPDATE: 2, SCHEMA: 3 };
    if (a.kind !== b.kind) return phase[a.kind] - phase[b.kind];
    const direction = a.kind === 'DELETE' ? -1 : 1;
    return direction * (rank.get(a.table)! - rank.get(b.table)!);
  });
  await client.query("SET LOCAL application_name = 'dbverse-merge'");
  await client.query('SET CONSTRAINTS ALL IMMEDIATE');
  const mode = await client.query<{ role: string }>(
    "SELECT current_setting('session_replication_role') AS role"
  );
  if (mode.rows[0].role !== 'origin') throw new Error('Merge requires origin replication mode.');
  for (const change of sorted) {
    const table = current.tables.find((t) => t.name === change.table)!;
    const before = change.before as Row | null;
    const after = change.after as Row | null;
    const values: (string | null)[] = [];
    const param = (value: string | null) => {
      values.push(value);
      return `$${values.length}`;
    };
    const predicate = () =>
      table.primaryKey
        .map((column) => `${quoteIdentifier(column)}::text = ${param(before![column])}`)
        .join(' AND ');
    let sql: string;
    if (change.kind === 'INSERT' && after) {
      const columns = table.columns.map((c) => c.name);
      sql = `INSERT INTO ${qualified(table.name)} (${columns.map(quoteIdentifier).join(', ')}) VALUES (${columns.map((c) => param(after[c])).join(', ')})`;
    } else if (change.kind === 'DELETE' && before) {
      sql = `DELETE FROM ${qualified(table.name)} WHERE ${predicate()}`;
    } else if (change.kind === 'UPDATE' && before && after) {
      const fields = change.fields.filter((c) => !table.primaryKey.includes(c));
      if (!fields.length) throw new Error('Unsupported primary key mutation.');
      sql = `UPDATE ${qualified(table.name)} SET ${fields.map((c) => `${quoteIdentifier(c)}=${param(after[c])}`).join(', ')} WHERE ${predicate()}`;
    } else throw new Error('Unsupported merge operation.');
    const result = await client.query(sql, values);
    if (result.rowCount !== 1)
      throw new Error(`Unexpected affected row count in ${change.table}. Merge rolled back.`);
  }
}

async function merge(input: MergeRequest, action: 'preview' | 'apply' | 'finalize') {
  const { pool, project } = requireWorkspace();
  if (!workspaceState.demoWorkspace || project.schema !== 'public')
    throw new Error('Merge is restricted to the local sample workspace.');
  const target = workspaceState.activeBranch;
  if (input?.target !== target || typeof input.source !== 'string' || input.source === target)
    throw new Error('Select a different source branch and check the active target.');
  const source = input.source;
  const choices = readChoices(input.choices);
  const meta = await metadataPool.connect();
  let client: pg.PoolClient | undefined;
  try {
    await meta.query('BEGIN');
    await meta.query("SET LOCAL lock_timeout = '5s'");
    await meta.query('SELECT pg_advisory_xact_lock(hashtext($1))', [project.id]);
    const targetHead = await getHead(project.id, target, meta);
    const sourceHead = await getHead(project.id, source, meta);
    if (!targetHead || !sourceHead) throw new Error('Both branches require committed versions.');
    const result = await meta.query<CommitRecord>(
      'SELECT * FROM commits WHERE project_id=$1 ORDER BY seq',
      [project.id]
    );
    const records = result.rows;
    const seen = new Set<string>();
    for (const record of records) {
      if (
        !verifyCommit(record) ||
        (record.parent_id !== null && !seen.has(record.parent_id)) ||
        (record.merge_parent_id != null &&
          (!seen.has(record.merge_parent_id) || record.merge_parent_id === record.parent_id))
      ) {
        throw new Error('Commit history integrity check failed.');
      }
      seen.add(record.id);
    }
    const baseId = commonAncestor(records, targetHead.id, sourceHead.id);
    if (baseId === sourceHead.id)
      throw new Error('Source HEAD is already included in the target history.');
    const base = records.find((r) => r.id === baseId)!;
    const planned = mergeSnapshots(
      base.snapshot,
      targetHead.snapshot,
      sourceHead.snapshot,
      choices
    );
    const changes = diff(targetHead.snapshot, planned.snapshot);
    if (changes.length > MAX_CHANGES || planned.conflicts.length > MAX_CONFLICTS)
      throw new Error('Merge exceeds prototype limits (500 row changes or 100 conflicts).');
    const token = hash({
      project: project.id,
      source,
      target,
      sourceHead: sourceHead.id,
      targetHead: targetHead.id,
      base: base.id,
      choices,
      snapshot: planned.snapshot,
    });
    client = await pool.connect();
    await client.query(
      action === 'preview' ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN'
    );
    await client.query("SET LOCAL lock_timeout = '5s'");
    const locked = action === 'preview' ? null : await lockTables(client);
    const live = await captureSnapshotWithClient(client, project.schema);
    if (locked && hash(locked) !== hash(live.tables.map((t) => t.name)))
      throw new Error('Public table set changed; retry.');
    const clean = hash(live) === hash(targetHead.snapshot);
    const matches = hash(live) === hash(planned.snapshot);
    if (
      !clean &&
      (!matches || planned.unresolved.length) &&
      !(action === 'preview' && planned.unresolved.length)
    )
      throw new Error(
        'Target has uncommitted changes that do not match this merge plan. Commit or resolve them first.'
      );
    const preview = {
      source,
      target,
      sourceHead: sourceHead.id,
      targetHead: targetHead.id,
      base: base.id,
      token,
      conflicts: planned.conflicts,
      unresolved: planned.unresolved,
      changes,
      readyToRecord: matches && !planned.unresolved.length,
    };
    if (action === 'preview') {
      await client.query('COMMIT');
      await meta.query('COMMIT');
      return preview;
    }
    if (input.token !== token || planned.unresolved.length)
      throw new Error('Resolve every conflict and regenerate the preview before continuing.');
    if (action === 'apply') {
      if (!matches) {
        if (!clean) throw new Error('Target changed after preview.');
        await applyChanges(client, live, changes);
        const actual = await captureSnapshotWithClient(client, project.schema);
        if (hash(actual) !== hash(planned.snapshot))
          throw new Error(
            'Actual database state differs from the planned merge. All changes rolled back.'
          );
      }
      await client.query('COMMIT');
      await meta.query('COMMIT');
      return { ...preview, readyToRecord: true };
    }
    if (!matches) throw new Error('Apply the merge before recording its commit.');
    const message = String(input.message ?? `Merge ${source} into ${target}`).trim();
    const author = String(input.author ?? 'Developer').trim();
    if (!message || message.length > 200 || !author || author.length > 100)
      throw new Error('Invalid commit message or author.');
    const summary = { INSERT: 0, UPDATE: 0, DELETE: 0, SCHEMA: 0 };
    for (const change of changes) summary[change.kind]++;
    const payload = {
      project_id: project.id,
      parent_id: targetHead.id,
      merge_parent_id: sourceHead.id,
      message,
      author,
      created_at: new Date().toISOString(),
      snapshot: live,
      changes,
      summary,
    };
    const commit: CommitRecord = { ...payload, id: commitHash(payload) };
    await insertCommit(meta, commit, target);
    // Metadata commit is separate from the earlier target data transaction.
    // Target tables remain locked until its committed state has been recorded.
    await meta.query('COMMIT');
    await client.query('COMMIT');
    return { id: commit.id, parentId: commit.parent_id, mergeParentId: commit.merge_parent_id };
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    await meta.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client?.release();
    meta.release();
  }
}

export const previewMerge = (input: MergeRequest) => merge(input, 'preview');
export const applyMerge = (input: MergeRequest) => merge(input, 'apply');
export const recordMerge = (input: MergeRequest) => merge(input, 'finalize');
