import 'dotenv/config';
import pg from 'pg';

const { Pool } = pg;

export const config = {
  port: Number(process.env.PORT ?? 4000),
  metadataUrl:
    process.env.METADATA_URL ?? 'postgresql://dbverse:dbverse_local@127.0.0.1:5433/dbverse_meta',
  demoUrl: process.env.DEMO_URL ?? 'postgresql://demo:demo_local@127.0.0.1:5434/shop_demo',
};

export const metadataPool = new Pool({
  connectionString: config.metadataUrl,
  connectionTimeoutMillis: 5000,
});

metadataPool.on('error', (error) => {
  console.error('Metadata pool:', error.message);
});

export function createTargetPool(url: string): pg.Pool {
  const pool = new Pool({
    connectionString: url,
    connectionTimeoutMillis: 5000,
    statement_timeout: 20000,
    max: 2,
  });
  pool.on('error', (error) => console.error('Target pool:', error.message));
  return pool;
}

// SQL parameters cannot represent identifiers such as table or database names.
export function quoteIdentifier(value: string): string {
  return '"' + value.replaceAll('"', '""') + '"';
}

export async function initializeMetadata(): Promise<void> {
  await metadataPool.query(`
    CREATE TABLE IF NOT EXISTS commits (
      seq bigserial PRIMARY KEY,
      id text UNIQUE NOT NULL,
      project_id text NOT NULL,
      parent_id text REFERENCES commits(id),
      message text NOT NULL,
      author text NOT NULL,
      created_at timestamptz NOT NULL,
      snapshot jsonb NOT NULL,
      changes jsonb NOT NULL,
      summary jsonb NOT NULL
    );
    ALTER TABLE commits ADD COLUMN IF NOT EXISTS merge_parent_id text REFERENCES commits(id);
    CREATE INDEX IF NOT EXISTS commits_project_seq
      ON commits(project_id, seq DESC);
    CREATE TABLE IF NOT EXISTS branches (
      project_id text NOT NULL,
      name text NOT NULL,
      database_name text NOT NULL,
      head_id text REFERENCES commits(id),
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(project_id, name)
    );
  `);
}
