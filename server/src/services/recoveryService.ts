import type pg from 'pg';
import { hash } from '../engine.js';
import { auditInstalled, listAuditTables } from '../repositories/auditRepository.js';
import {
  describeTable,
  existsWithKey,
  findDeletedParent,
  findDeletion,
  foreignKeys,
  lockRecoveryTables,
  referencedKey,
  restoreRow,
  validateRow,
  type DeletedRow,
  type TableDefinition,
} from '../repositories/recoveryRepository.js';
import { requireWorkspace, workspaceState } from './connectionService.js';
import { orderRecovery } from './recoveryPlanner.js';

const MAX_RECOVERY_ROWS = 50;

interface RecoveryRequest {
  eventId?: unknown;
  branch?: unknown;
  database?: unknown;
  token?: unknown;
}

interface PlannedRow {
  row: DeletedRow;
  definition: TableDefinition;
  dependsOn: string[];
}

interface Reference {
  child: string;
  constraint: string;
  parentTable: string;
  parentKey: string;
  status: 'existing' | 'restore';
  parentEventId: string | null;
}

async function createPlan(
  client: pg.PoolClient,
  eventId: string,
  branch: string,
  database: string,
  projectId: string,
  lockedOids?: Set<string>
) {
  const root = await findDeletion(client, eventId);
  const planned = new Map<string, PlannedRow>();
  const references: Reference[] = [];
  const identities = new Set<string>();
  const tracked = new Set(
    (await listAuditTables(client, 'public'))
      .filter((table) => table.supported && table.tracked)
      .map((table) => table.name)
  );

  async function describeLockedTable(table: string): Promise<TableDefinition> {
    const definition = await describeTable(client, table);
    if (lockedOids && !lockedOids.has(definition.oid)) {
      throw new Error(`Table changed while acquiring recovery locks: ${table}.`);
    }
    return definition;
  }

  async function visit(row: DeletedRow): Promise<void> {
    if (planned.has(row.id)) return;
    if (planned.size >= MAX_RECOVERY_ROWS) throw new Error('Recovery exceeds the 50-row limit.');
    if (!tracked.has(row.table_name))
      throw new Error(`Enable or sync audit capture for ${row.table_name} first.`);
    const definition = await describeLockedTable(row.table_name);
    await validateRow(client, row, definition);
    const identity = JSON.stringify([row.table_name, row.key_json]);
    if (identities.has(identity))
      throw new Error('Multiple historical events target the same primary key.');
    identities.add(identity);
    const node: PlannedRow = { row, definition, dependsOn: [] };
    planned.set(row.id, node);

    for (const fk of await foreignKeys(client, definition.oid)) {
      if (fk.parent_schema !== 'public' || !fk.supported) {
        throw new Error(
          `Unsupported foreign key ${fk.name}: only supported same-type public-schema references are allowed.`
        );
      }
      const key = await referencedKey(client, row, fk);
      if (key === null) continue;
      await describeLockedTable(fk.parent_table);
      if (await existsWithKey(client, fk.parent_table, key)) {
        references.push({
          child: row.id,
          constraint: fk.name,
          parentTable: fk.parent_table,
          parentKey: key,
          status: 'existing',
          parentEventId: null,
        });
        continue;
      }
      const parent = await findDeletedParent(client, fk.parent_table, key, root.transaction_id);
      node.dependsOn.push(parent.id);
      references.push({
        child: row.id,
        constraint: fk.name,
        parentTable: fk.parent_table,
        parentKey: key,
        status: 'restore',
        parentEventId: parent.id,
      });
      await visit(parent);
    }
  }

  await visit(root);
  const order = orderRecovery(
    [...planned].map(([id, node]) => ({ id, dependsOn: node.dependsOn }))
  );
  const nodes = order.map((id) => planned.get(id)!);
  const steps = nodes.map(({ row, dependsOn }) => ({
    eventId: row.id,
    table: row.table_name,
    key: row.key_json,
    row: row.row_json,
    dependsOn,
    reason: row.id === root.id ? 'selected' : 'required-parent',
  }));
  const token = hash({
    projectId,
    database,
    branch,
    eventId,
    transaction: root.transaction_id,
    steps,
    references,
    definitions: nodes.map((node) => node.definition),
  });
  return {
    nodes,
    preview: {
      branch,
      database,
      eventId,
      transactionId: root.transaction_id,
      steps,
      references,
      token,
    },
  };
}

async function recover(input: RecoveryRequest, apply: boolean) {
  const { pool, project } = requireWorkspace();
  if (!workspaceState.demoWorkspace || project.schema !== 'public') {
    throw new Error('Recovery is restricted to the local sample workspace and its branches.');
  }
  const eventId = input?.eventId;
  if (
    typeof eventId !== 'string' ||
    !/^[1-9]\d{0,18}$/.test(eventId) ||
    BigInt(eventId) > 9223372036854775807n
  ) {
    throw new Error('Enter a valid DELETE event ID.');
  }
  if (apply && (typeof input.token !== 'string' || !/^[a-f0-9]{64}$/.test(input.token))) {
    throw new Error('Preview the recovery before applying it.');
  }
  const branch = workspaceState.activeBranch;
  const client = await pool.connect();
  try {
    // Apply uses READ COMMITTED so the plan reads fresh data after obtaining write-blocking locks.
    await client.query(apply ? 'BEGIN' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL TIME ZONE 'UTC'");
    await client.query("SET LOCAL DateStyle TO 'ISO, YMD'");
    const database = (await client.query<{ name: string }>('SELECT current_database() AS name'))
      .rows[0].name;
    if (input.branch !== branch || input.database !== database)
      throw new Error('Active branch changed. Reload the recovery page.');
    if (!(await auditInstalled(client))) throw new Error('Enable audit capture first.');
    const lockedOids = apply ? await lockRecoveryTables(client) : undefined;
    const plan = await createPlan(client, eventId, branch, database, project.id, lockedOids);
    if (!apply) {
      await client.query('COMMIT');
      return plan.preview;
    }
    if (input.token !== plan.preview.token)
      throw new Error('Recovery plan changed. Create a new preview.');
    const replication = await client.query<{ role: string }>(
      "SELECT current_setting('session_replication_role') AS role"
    );
    if (replication.rows[0].role !== 'origin')
      throw new Error('Recovery requires origin replication mode.');
    await client.query("SET LOCAL application_name = 'dbverse-recovery'");
    await client.query('SET CONSTRAINTS ALL IMMEDIATE');
    for (const node of plan.nodes) await restoreRow(client, node.row, node.definition);
    const result = await client.query<{ count: number; transaction_id: string }>(`
      SELECT count(*)::int AS count, pg_current_xact_id()::text AS transaction_id
      FROM dbverse_audit.row_events WHERE database_name=current_database()
        AND transaction_id=pg_current_xact_id()::text AND operation='INSERT'
        AND application_name='dbverse-recovery'
    `);
    if (result.rows[0].count !== plan.nodes.length)
      throw new Error('Recovery audit verification failed.');
    await client.query('COMMIT');
    return {
      branch,
      database,
      restored: plan.nodes.length,
      transactionId: result.rows[0].transaction_id,
      eventIds: plan.preview.steps.map((step) => step.eventId),
    };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export function previewRecovery(input: RecoveryRequest) {
  return recover(input, false);
}

export function applyRecovery(input: RecoveryRequest) {
  return recover(input, true);
}
