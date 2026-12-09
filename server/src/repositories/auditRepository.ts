import type pg from 'pg';
import { quoteIdentifier } from '../database/database.js';

const AUDIT_SCHEMA = 'dbverse_audit';
const CAPTURE_TRIGGER = 'dbverse_capture_row';

type Queryable = pg.Pool | pg.PoolClient;

export interface AuditTable {
  name: string;
  supported: boolean;
  tracked: boolean;
  collision: boolean;
}

export interface AuditEvent {
  id: string;
  database_name: string;
  schema_name: string;
  table_name: string;
  operation: 'INSERT' | 'UPDATE' | 'DELETE';
  transaction_id: string;
  occurred_at: Date;
  database_user: string;
  application_name: string;
  primary_key_columns: string[];
  before_key: string | null;
  after_key: string | null;
  before_json: string | null;
  after_json: string | null;
  changed_fields: string[];
}

export async function auditInstalled(db: Queryable): Promise<boolean> {
  const result = await db.query<{ installed: boolean; reserved: boolean }>(`
    SELECT EXISTS (
      SELECT 1 FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'dbverse_audit' AND c.relname = 'row_events'
        AND c.relkind = 'r'
    ) AS installed,
    EXISTS (
      SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'dbverse_audit'
    ) AS reserved
  `);
  const { installed, reserved } = result.rows[0];
  if (reserved && !installed) {
    throw new Error('The reserved dbverse_audit schema already exists without its event table.');
  }
  return installed;
}

export async function listAuditTables(db: Queryable, schema: string): Promise<AuditTable[]> {
  const result = await db.query<AuditTable>(
    `
    SELECT c.relname AS name,
      (c.relkind = 'r' AND NOT c.relispartition AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_inherits i
        WHERE i.inhrelid = c.oid OR i.inhparent = c.oid
      )) AS supported,
      COALESCE(t.tgenabled IN ('O', 'A') AND fn.nspname = 'dbverse_audit'
        AND f.proname = 'capture_row' AND t.tgtype = 29, false) AS tracked,
      (t.oid IS NOT NULL AND NOT COALESCE(fn.nspname = 'dbverse_audit'
        AND f.proname = 'capture_row', false)) AS collision
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    LEFT JOIN pg_catalog.pg_trigger t ON t.tgrelid = c.oid
      AND t.tgname = $2 AND NOT t.tgisinternal
    LEFT JOIN pg_catalog.pg_proc f ON f.oid = t.tgfoid
    LEFT JOIN pg_catalog.pg_namespace fn ON fn.oid = f.pronamespace
    WHERE n.nspname = $1 AND c.relkind IN ('r', 'p', 'f')
    ORDER BY c.relname
  `,
    [schema, CAPTURE_TRIGGER]
  );
  return result.rows;
}

// Internal tables are intentionally outside the schema captured by snapshotService.
export async function initializeAudit(client: pg.PoolClient): Promise<void> {
  await auditInstalled(client);
  await client.query(`
    CREATE SCHEMA IF NOT EXISTS dbverse_audit;

    CREATE TABLE IF NOT EXISTS dbverse_audit.row_events (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      database_name text NOT NULL,
      schema_name text NOT NULL,
      table_name text NOT NULL,
      operation text NOT NULL CHECK (operation IN ('INSERT', 'UPDATE', 'DELETE')),
      transaction_id text NOT NULL,
      occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      database_user text NOT NULL,
      application_name text NOT NULL,
      primary_key_columns text[] NOT NULL,
      before_key jsonb,
      after_key jsonb,
      before_row jsonb,
      after_row jsonb,
      changed_fields text[] NOT NULL DEFAULT '{}'
    );

    CREATE INDEX IF NOT EXISTS row_events_database_schema_id
      ON dbverse_audit.row_events (database_name, schema_name, id DESC);

    CREATE OR REPLACE FUNCTION dbverse_audit.capture_row()
    RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog
    AS $capture$
    DECLARE
      old_data jsonb;
      new_data jsonb;
      old_key jsonb;
      new_key jsonb;
      key_columns text[];
      modified_columns text[] := ARRAY[]::text[];
    BEGIN
      IF TG_OP <> 'INSERT' THEN
        old_data := to_jsonb(OLD);
      END IF;
      IF TG_OP <> 'DELETE' THEN
        new_data := to_jsonb(NEW);
      END IF;

      SELECT COALESCE(array_agg(a.attname::text ORDER BY k.ordinality), ARRAY[]::text[])
        INTO key_columns
      FROM pg_index i
      CROSS JOIN LATERAL unnest(i.indkey::smallint[]) WITH ORDINALITY AS k(attnum, ordinality)
      JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
      WHERE i.indrelid = TG_RELID AND i.indisprimary AND k.ordinality <= i.indnkeyatts;

      IF old_data IS NOT NULL THEN
        SELECT jsonb_object_agg(column_name, old_data -> column_name) INTO old_key
        FROM unnest(key_columns) AS keys(column_name);
      END IF;
      IF new_data IS NOT NULL THEN
        SELECT jsonb_object_agg(column_name, new_data -> column_name) INTO new_key
        FROM unnest(key_columns) AS keys(column_name);
      END IF;
      IF TG_OP = 'UPDATE' THEN
        SELECT ARRAY(
          SELECT field FROM jsonb_object_keys(new_data) AS fields(field)
          WHERE (old_data -> field) IS DISTINCT FROM (new_data -> field)
          ORDER BY field
        ) INTO modified_columns;
      END IF;

      INSERT INTO dbverse_audit.row_events (
        database_name, schema_name, table_name, operation,
        transaction_id, database_user, application_name,
        primary_key_columns, before_key, after_key,
        before_row, after_row, changed_fields
      ) VALUES (
        current_database(), TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP,
        pg_current_xact_id()::text, session_user, current_setting('application_name'),
        key_columns, old_key, new_key, old_data, new_data, modified_columns
      );

      -- The return value of an AFTER ROW trigger is ignored by PostgreSQL.
      RETURN NULL;
    END;
    $capture$;
  `);
}

export async function installAuditTriggers(client: pg.PoolClient, schema: string): Promise<void> {
  if (schema === AUDIT_SCHEMA) throw new Error('The audit schema cannot be tracked.');
  const tables = await listAuditTables(client, schema);
  for (const table of tables.filter((item) => item.supported)) {
    if (table.collision) throw new Error(`Trigger name is already in use on ${table.name}.`);
    const qualified = `${quoteIdentifier(schema)}.${quoteIdentifier(table.name)}`;
    await client.query(`
      CREATE OR REPLACE TRIGGER ${CAPTURE_TRIGGER}
      AFTER INSERT OR UPDATE OR DELETE ON ${qualified}
      FOR EACH ROW EXECUTE FUNCTION dbverse_audit.capture_row()
    `);
    await client.query(`ALTER TABLE ${qualified} ENABLE TRIGGER ${CAPTURE_TRIGGER}`);
  }
}

export async function listAuditEvents(db: Queryable, schema: string) {
  // Return JSON as text to avoid losing precision on large PostgreSQL numerics in JavaScript.
  const result = await db.query<AuditEvent>(
    `
    SELECT id::text AS id, database_name, schema_name, table_name, operation,
      transaction_id, occurred_at, database_user, application_name, primary_key_columns,
      before_key::text AS before_key, after_key::text AS after_key,
      jsonb_pretty(before_row) AS before_json, jsonb_pretty(after_row) AS after_json,
      changed_fields
    FROM dbverse_audit.row_events
    WHERE database_name = current_database() AND schema_name = $1
    ORDER BY id DESC LIMIT 100
  `,
    [schema]
  );
  return result.rows;
}

// A PostgreSQL template clone contains its parent's audit data. Clear only the new clone.
export async function resetClonedAuditHistory(pool: pg.Pool): Promise<void> {
  if (await auditInstalled(pool)) {
    await pool.query('TRUNCATE dbverse_audit.row_events RESTART IDENTITY');
  }
}
