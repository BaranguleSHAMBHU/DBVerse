import type pg from 'pg';
import { quoteIdentifier } from '../database/database.js';

export interface DeletedRow {
  id: string;
  table_name: string;
  transaction_id: string;
  primary_key_columns: string[];
  row_json: string;
  key_json: string;
}

export interface TableDefinition {
  oid: string;
  columns: string[];
  primary_key: string[];
  supported: boolean;
  signature: string;
}

export interface ForeignKey {
  name: string;
  parent_schema: string;
  parent_table: string;
  child_columns: string[];
  parent_columns: string[];
  match_type: string;
  supported: boolean;
}

const qualified = (table: string) => `public.${quoteIdentifier(table)}`;
const deletedFields = `id::text, table_name, transaction_id, primary_key_columns,
  before_row::text AS row_json, before_key::text AS key_json`;
const currentScope = `database_name = current_database() AND schema_name = 'public'
  AND operation = 'DELETE' AND before_row IS NOT NULL`;

export async function findDeletion(client: pg.PoolClient, id: string): Promise<DeletedRow> {
  const result = await client.query<DeletedRow>(
    `
    SELECT ${deletedFields} FROM dbverse_audit.row_events
    WHERE ${currentScope} AND id = $1::bigint
  `,
    [id]
  );
  if (!result.rows[0]) throw new Error('DELETE event not found in the active branch.');
  return result.rows[0];
}

export async function describeTable(
  client: pg.PoolClient,
  table: string
): Promise<TableDefinition> {
  const result = await client.query<TableDefinition>(
    `
    SELECT c.oid::text AS oid,
      ARRAY(SELECT a.attname::text FROM pg_attribute a
        WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum) AS columns,
      ARRAY(SELECT a.attname::text FROM pg_constraint p
        CROSS JOIN LATERAL unnest(p.conkey) WITH ORDINALITY k(attnum, position)
        JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=k.attnum
        WHERE p.conrelid=c.oid AND p.contype='p' ORDER BY k.position) AS primary_key,
      (c.relkind='r' AND NOT c.relispartition AND NOT c.relrowsecurity
        AND NOT EXISTS (SELECT 1 FROM pg_inherits i WHERE i.inhrelid=c.oid OR i.inhparent=c.oid)
        AND NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0
          AND NOT a.attisdropped AND a.attgenerated<>'')
        AND NOT EXISTS (SELECT 1 FROM pg_rewrite r WHERE r.ev_class=c.oid)
        AND NOT EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_proc f ON f.oid=t.tgfoid
          JOIN pg_namespace n ON n.oid=f.pronamespace
          WHERE t.tgrelid=c.oid AND NOT t.tgisinternal AND NOT
            (t.tgname='dbverse_capture_row' AND n.nspname='dbverse_audit' AND f.proname='capture_row'))
      ) AS supported,
      jsonb_build_object('columns', (SELECT jsonb_agg(jsonb_build_array(a.attname,
        a.atttypid, a.atttypmod, a.attnotnull, a.attidentity, a.attgenerated, a.attcollation)
        ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),
        'constraints', (SELECT jsonb_agg(pg_get_constraintdef(p.oid) ORDER BY p.conname)
          FROM pg_constraint p WHERE p.conrelid=c.oid))::text AS signature
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname=$1
  `,
    [table]
  );
  const definition = result.rows[0];
  if (!definition?.supported) throw new Error(`Unsupported or missing recovery table: ${table}.`);
  return definition;
}

export async function foreignKeys(client: pg.PoolClient, oid: string): Promise<ForeignKey[]> {
  const result = await client.query<ForeignKey>(
    `
    SELECT p.conname AS name, ns.nspname AS parent_schema, parent.relname AS parent_table,
      array_agg(child_col.attname::text ORDER BY k.position) AS child_columns,
      array_agg(parent_col.attname::text ORDER BY k.position) AS parent_columns,
      p.confmatchtype::text AS match_type,
      bool_and(child_col.atttypid=parent_col.atttypid AND child_col.atttypid IN
        ('int2'::regtype, 'int4'::regtype, 'int8'::regtype, 'text'::regtype,
         'varchar'::regtype, 'uuid'::regtype, 'numeric'::regtype)) AS supported
    FROM pg_constraint p
    JOIN pg_class parent ON parent.oid=p.confrelid
    JOIN pg_namespace ns ON ns.oid=parent.relnamespace
    CROSS JOIN LATERAL unnest(p.conkey,p.confkey) WITH ORDINALITY k(child_num,parent_num,position)
    JOIN pg_attribute child_col ON child_col.attrelid=p.conrelid AND child_col.attnum=k.child_num
    JOIN pg_attribute parent_col ON parent_col.attrelid=p.confrelid AND parent_col.attnum=k.parent_num
    WHERE p.conrelid=$1::oid AND p.contype='f'
    GROUP BY p.oid,p.conname,ns.nspname,parent.relname,p.confmatchtype
    ORDER BY p.conname
  `,
    [oid]
  );
  return result.rows;
}

/** Compare JSON field values exactly, not with array/object containment. */
export async function existsWithKey(
  client: pg.PoolClient,
  table: string,
  key: string
): Promise<boolean> {
  const result = await client.query<{ found: boolean }>(
    `
    SELECT EXISTS (SELECT 1 FROM ${qualified(table)} t
      WHERE NOT EXISTS (SELECT 1 FROM jsonb_each($1::jsonb) k
        WHERE (to_jsonb(t)->k.key) IS DISTINCT FROM k.value)) AS found
  `,
    [key]
  );
  return result.rows[0].found;
}

export async function validateRow(
  client: pg.PoolClient,
  row: DeletedRow,
  def: TableDefinition
): Promise<void> {
  if (
    !row.key_json ||
    !def.primary_key.length ||
    JSON.stringify(row.primary_key_columns) !== JSON.stringify(def.primary_key)
  ) {
    throw new Error(`Primary key missing or changed on ${row.table_name}.`);
  }
  const result = await client.query<{ valid: boolean }>(
    `
    SELECT ARRAY(SELECT jsonb_object_keys($1::jsonb) ORDER BY 1)
      = ARRAY(SELECT unnest($2::text[]) ORDER BY 1)
      AND (SELECT jsonb_object_agg(k, $1::jsonb->k) FROM unnest($3::text[]) AS keys(k)) = $4::jsonb
      AND NOT EXISTS (SELECT 1 FROM jsonb_each($4::jsonb) k WHERE k.value='null'::jsonb)
      AND (SELECT to_jsonb(r)=$1::jsonb FROM jsonb_populate_record(NULL::${qualified(row.table_name)},$1::jsonb) r)
      AS valid
  `,
    [row.row_json, def.columns, def.primary_key, row.key_json]
  );
  if (!result.rows[0].valid)
    throw new Error(`Historical row does not match the current schema: ${row.table_name}.`);
  if (await existsWithKey(client, row.table_name, row.key_json)) {
    throw new Error(
      `Recovery conflict: primary key already exists in ${row.table_name}: ${row.key_json}.`
    );
  }
}

export async function referencedKey(
  client: pg.PoolClient,
  row: DeletedRow,
  fk: ForeignKey
): Promise<string | null> {
  const result = await client.query<{ key: string; nulls: number }>(
    `
    SELECT jsonb_object_agg(parent_col,$1::jsonb->child_col)::text AS key,
      count(*) FILTER (WHERE ($1::jsonb->child_col) IS NULL OR ($1::jsonb->child_col)='null'::jsonb)::int AS nulls
    FROM unnest($2::text[],$3::text[]) AS cols(child_col,parent_col)
  `,
    [row.row_json, fk.child_columns, fk.parent_columns]
  );
  const { key, nulls } = result.rows[0];
  if (nulls === fk.child_columns.length || (nulls > 0 && fk.match_type === 's')) return null;
  if (nulls > 0) throw new Error(`Partial NULL composite foreign key: ${fk.name}.`);
  return key;
}

export async function findDeletedParent(
  client: pg.PoolClient,
  table: string,
  key: string,
  transaction: string
): Promise<DeletedRow> {
  const result = await client.query<DeletedRow>(
    `
    SELECT ${deletedFields} FROM dbverse_audit.row_events e
    WHERE ${currentScope} AND transaction_id=$1 AND table_name=$2
      AND NOT EXISTS (SELECT 1 FROM jsonb_each($3::jsonb) k
        WHERE (e.before_row->k.key) IS DISTINCT FROM k.value)
    ORDER BY id LIMIT 2
  `,
    [transaction, table, key]
  );
  if (result.rows.length !== 1) {
    throw new Error(`Missing or ambiguous historical parent: ${table} ${key}.`);
  }
  return result.rows[0];
}

/** Lock public tables before rebuilding the preview. This is deliberately coarse for the local MVP. */
export async function lockRecoveryTables(client: pg.PoolClient): Promise<Set<string>> {
  const result = await client.query<{ name: string; oid: string }>(`
    SELECT c.relname AS name, c.oid::text AS oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p') ORDER BY c.relname
  `);
  for (const { name } of result.rows) {
    await client.query(`LOCK TABLE ONLY ${qualified(name)} IN SHARE ROW EXCLUSIVE MODE`);
  }
  await client.query('LOCK TABLE dbverse_audit.row_events IN SHARE ROW EXCLUSIVE MODE');
  return new Set(result.rows.map((table) => table.oid));
}

export async function restoreRow(
  client: pg.PoolClient,
  row: DeletedRow,
  def: TableDefinition
): Promise<void> {
  const table = qualified(row.table_name);
  const columns = def.columns.map(quoteIdentifier).join(', ');
  const values = def.columns.map((column) => `r.${quoteIdentifier(column)}`).join(', ');
  const result = await client.query<{ valid: boolean }>(
    `
    INSERT INTO ${table} AS restored (${columns}) OVERRIDING SYSTEM VALUE
    SELECT ${values} FROM jsonb_populate_record(NULL::${table},$1::jsonb) r
    RETURNING to_jsonb(restored)=$1::jsonb AS valid
  `,
    [row.row_json]
  );
  if (result.rowCount !== 1 || !result.rows[0].valid) {
    throw new Error(`Restored row verification failed: ${row.table_name}.`);
  }
}
