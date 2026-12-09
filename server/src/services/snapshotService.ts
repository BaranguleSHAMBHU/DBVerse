import type pg from 'pg';
import { quoteIdentifier } from '../database/database.js';
import { key, type Snapshot, type Table, type Row } from '../engine.js';
import { requireWorkspace } from './connectionService.js';

const MAX_SNAPSHOT_ROWS = 10000;

// Keep the Phase 2 representation and ordering unchanged for existing commit hashes.
export async function captureSnapshot(override?: pg.Pool): Promise<Snapshot> {
  const { pool, project } = requireWorkspace();
  const client = await (override ?? pool).connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const snapshot = await captureSnapshotWithClient(client, project.schema);
    await client.query('COMMIT');
    return snapshot;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

// Also usable inside an existing write transaction, without opening another connection.
export async function captureSnapshotWithClient(
  client: pg.PoolClient,
  schema: string
): Promise<Snapshot> {
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  await client.query("SET LOCAL DateStyle TO 'ISO, YMD'");
  await client.query('SET LOCAL extra_float_digits TO 3');

  const tables: Table[] = [];
  const names = await client.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema=$1 AND table_type='BASE TABLE' ORDER BY table_name`,
    [schema]
  );
  let totalRows = 0;
  for (const { table_name: name } of names.rows) {
    const columnsResult = await client.query(
      `SELECT column_name AS name, data_type, udt_schema, udt_name, is_nullable,
       column_default, character_maximum_length, numeric_precision, numeric_scale
       FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2
       ORDER BY ordinal_position`,
      [schema, name]
    );
    const primaryKeyResult = await client.query<{ column_name: string }>(
      `SELECT k.column_name FROM information_schema.table_constraints t
       JOIN information_schema.key_column_usage k ON t.constraint_catalog=k.constraint_catalog
       AND t.constraint_schema=k.constraint_schema AND t.constraint_name=k.constraint_name
       AND t.table_name=k.table_name
       WHERE t.table_schema=$1 AND t.table_name=$2 AND t.constraint_type='PRIMARY KEY'
       ORDER BY k.ordinal_position`,
      [schema, name]
    );
    const primaryKey = primaryKeyResult.rows.map((row) => String(row.column_name));
    if (!primaryKey.length) {
      throw new Error(`Table ${name} has no primary key. This prototype requires primary keys.`);
    }
    const constraints = await client.query<{ definition: string }>(
      `SELECT conname || ': ' || pg_get_constraintdef(c.oid) AS definition
       FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid
       JOIN pg_namespace n ON n.oid=t.relnamespace
       WHERE n.nspname=$1 AND t.relname=$2 ORDER BY conname`,
      [schema, name]
    );
    const columns = columnsResult.rows.map((row) => ({
      name: String(row.name),
      type:
        row.data_type +
        (row.data_type === 'USER-DEFINED' || row.data_type === 'ARRAY'
          ? ` (${row.udt_schema}.${row.udt_name})`
          : row.character_maximum_length
            ? `(${row.character_maximum_length})`
            : row.data_type === 'numeric' && row.numeric_precision
              ? `(${row.numeric_precision},${row.numeric_scale})`
              : ''),
      nullable: row.is_nullable === 'YES',
      default: row.column_default as string | null,
    }));
    const projection = columns
      .map((column) => `${quoteIdentifier(column.name)}::text AS ${quoteIdentifier(column.name)}`)
      .join(',');
    const qualifiedName = `${quoteIdentifier(schema)}.${quoteIdentifier(name)}`;
    const result = await client.query<Row>(`SELECT ${projection} FROM ${qualifiedName} LIMIT $1`, [
      MAX_SNAPSHOT_ROWS - totalRows + 1,
    ]);
    totalRows += result.rows.length;
    if (totalRows > MAX_SNAPSHOT_ROWS) {
      throw new Error('Prototype limit: 10,000 total rows per snapshot.');
    }
    const rows = result.rows;
    rows.sort((a, b) => {
      const left = key(a, primaryKey);
      const right = key(b, primaryKey);
      return left < right ? -1 : left > right ? 1 : 0;
    });
    tables.push({
      name,
      columns,
      primaryKey,
      constraints: constraints.rows.map((row) => row.definition),
      rows,
    });
  }
  return { schema, tables };
}
