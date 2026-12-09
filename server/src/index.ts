import 'dotenv/config';
import express from 'express';
import pg from 'pg';
import { diff, hash, key, verifyCommit, type Snapshot, type Table, type Row } from './engine.js';
const { Pool } = pg;
const meta = new Pool({
  connectionString:
    process.env.METADATA_URL ?? 'postgresql://dbverse:dbverse_local@127.0.0.1:5433/dbverse_meta',
  connectionTimeoutMillis: 5000,
});
meta.on('error', (e) => console.error('Metadata pool:', e.message));
let target: pg.Pool | null = null;
let project: { id: string; name: string; host: string; schema: string } | null = null;
let busy = false;
type Branch = { name: string; database_name: string; head_id: string | null; created_at: string };
let activeBranch = 'main',
  rootUrl = '',
  demoWorkspace = false;
function databaseUrl(name: string) {
  const u = new URL(rootUrl);
  u.pathname = '/' + encodeURIComponent(name);
  return u.toString();
}
function makePool(url: string) {
  const pool = new Pool({
    connectionString: url,
    connectionTimeoutMillis: 5000,
    statement_timeout: 20000,
    max: 2,
  });
  pool.on('error', (e) => console.error('Target pool:', e.message));
  return pool;
}
async function branches(id: string): Promise<Branch[]> {
  return (
    await meta.query(
      `SELECT name,database_name,head_id,created_at FROM branches WHERE project_id=$1 ORDER BY CASE WHEN name='main' THEN 0 ELSE 1 END,created_at`,
      [id]
    )
  ).rows;
}

const ident = (s: string) => '"' + s.replaceAll('"', '""') + '"';
const app = express();
app.use(express.json({ limit: '32kb' }));
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && !['http://localhost:5173', 'http://127.0.0.1:5173'].includes(origin)) {
    res.status(403).json({ error: 'Local workspace only' });
    return;
  }
  next();
});
const route =
  (fn: (req: express.Request, res: express.Response) => Promise<unknown>): express.RequestHandler =>
  (req, res, next) => {
    fn(req, res).catch(next);
  };
async function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  if (busy) throw new Error('Another workspace operation is running. Try again.');
  busy = true;
  try {
    return await fn();
  } finally {
    busy = false;
  }
}
async function connect(url: string, schema: string, demo: boolean) {
  const u = new URL(url);
  if (!['postgres:', 'postgresql:'].includes(u.protocol))
    throw new Error('Use a PostgreSQL connection.');
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schema)) throw new Error('Invalid schema name.');
  const candidate = new Pool({
    connectionString: url,
    connectionTimeoutMillis: 5000,
    statement_timeout: 20000,
    max: 2,
  });
  candidate.on('error', (e) => console.error('Target pool:', e.message));
  try {
    const r = await candidate.query(
      'SELECT current_database() AS name, EXISTS (SELECT 1 FROM pg_namespace WHERE nspname=$1) AS valid',
      [schema]
    );
    if (!r.rows[0].valid) throw new Error('Schema does not exist');
    const p = {
      id: hash([u.hostname, u.port || '5432', r.rows[0].name, schema]),
      name: r.rows[0].name,
      host: u.hostname,
      schema,
    };
    await meta.query(
      `INSERT INTO branches(project_id,name,database_name,head_id) VALUES($1,'main',$2,(SELECT id FROM commits WHERE project_id=$1 ORDER BY seq DESC LIMIT 1)) ON CONFLICT(project_id,name) DO NOTHING`,
      [p.id, p.name]
    );
    const old = target;
    target = candidate;
    project = p;
    rootUrl = url;
    activeBranch = 'main';
    demoWorkspace =
      demo &&
      ['127.0.0.1', 'localhost'].includes(u.hostname) &&
      u.port === '5434' &&
      p.name === 'shop_demo' &&
      decodeURIComponent(u.username) === 'demo';
    if (old) await old.end();
    return p;
  } catch (e) {
    await candidate.end();
    throw e;
  }
}
function ready() {
  if (!target || !project) throw new Error('Connect a database first.');
  return { pool: target, p: project };
}
async function capture(override?: pg.Pool): Promise<Snapshot> {
  const { pool: current, p } = ready();
  const pool = override ?? current;
  const c = await pool.connect();
  try {
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await c.query("SET LOCAL TIME ZONE 'UTC'");
    await c.query("SET LOCAL DateStyle TO 'ISO, YMD'");
    await c.query('SET LOCAL extra_float_digits TO 3');
    const tables: Table[] = [];
    const names = await c.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema=$1 AND table_type='BASE TABLE' ORDER BY table_name`,
      [p.schema]
    );
    let total = 0;
    for (const { table_name: name } of names.rows) {
      const cols = await c.query(
        `SELECT column_name AS name, data_type, udt_schema, udt_name, is_nullable, column_default, character_maximum_length, numeric_precision, numeric_scale FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2 ORDER BY ordinal_position`,
        [p.schema, name]
      );
      const pk = await c.query(
        `SELECT k.column_name FROM information_schema.table_constraints t JOIN information_schema.key_column_usage k ON t.constraint_catalog=k.constraint_catalog AND t.constraint_schema=k.constraint_schema AND t.constraint_name=k.constraint_name AND t.table_name=k.table_name WHERE t.table_schema=$1 AND t.table_name=$2 AND t.constraint_type='PRIMARY KEY' ORDER BY k.ordinal_position`,
        [p.schema, name]
      );
      const primaryKey = pk.rows.map((r) => String(r.column_name));
      if (!primaryKey.length)
        throw new Error(`Table ${name} has no primary key. This prototype requires primary keys.`);
      const constraints = await c.query(
        `SELECT conname || ': ' || pg_get_constraintdef(c.oid) AS definition FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname=$1 AND t.relname=$2 ORDER BY conname`,
        [p.schema, name]
      );
      const columns = cols.rows.map((r) => ({
        name: String(r.name),
        type:
          r.data_type +
          (r.data_type === 'USER-DEFINED' || r.data_type === 'ARRAY'
            ? ` (${r.udt_schema}.${r.udt_name})`
            : r.character_maximum_length
              ? `(${r.character_maximum_length})`
              : r.data_type === 'numeric' && r.numeric_precision
                ? `(${r.numeric_precision},${r.numeric_scale})`
                : ''),
        nullable: r.is_nullable === 'YES',
        default: r.column_default as string | null,
      }));
      const result = await c.query(
        `SELECT ${columns.map((col) => `${ident(col.name)}::text AS ${ident(col.name)}`).join(',')} FROM ${ident(p.schema)}.${ident(name)} LIMIT ${10000 - total + 1}`
      );
      total += result.rows.length;
      if (total > 10000) throw new Error('Prototype limit: 10,000 total rows per snapshot.');
      const rows = result.rows as Row[];
      rows.sort((a, b) => {
        const x = key(a, primaryKey),
          y = key(b, primaryKey);
        return x < y ? -1 : x > y ? 1 : 0;
      });
      tables.push({
        name,
        columns,
        primaryKey,
        constraints: constraints.rows.map((r) => r.definition),
        rows,
      });
    }
    await c.query('COMMIT');
    return { schema: p.schema, tables };
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
async function history(id: string) {
  const r = await meta.query(
    `WITH RECURSIVE lineage AS (SELECT c.* FROM commits c JOIN branches b ON b.head_id=c.id WHERE b.project_id=$1 AND b.name=$2 UNION ALL SELECT c.* FROM commits c JOIN lineage l ON c.id=l.parent_id WHERE c.project_id=$1) SELECT id,parent_id,message,author,created_at,summary FROM lineage ORDER BY seq DESC`,
    [id, activeBranch]
  );
  return r.rows;
}
async function head(id: string) {
  const r = await meta.query(
    'SELECT c.* FROM commits c JOIN branches b ON b.head_id=c.id WHERE b.project_id=$1 AND b.name=$2',
    [id, activeBranch]
  );
  return r.rows[0];
}
async function cleanHead() {
  const { p } = ready(),
    last = await head(p.id);
  if (!last) throw new Error('Create a baseline commit first.');
  if (hash(last.snapshot) !== hash(await capture()))
    throw new Error('Commit pending changes before using branch operations.');
  return last;
}
app.get(
  '/api/health',
  route(async (_req, res) => {
    await meta.query('SELECT 1');
    res.json({ ok: true, project });
  })
);
app.post(
  '/api/connect',
  route(async (req, res) => {
    const { host, port, database, user, password, schema = 'public', demo } = req.body;
    const url = demo
      ? (process.env.DEMO_URL ?? 'postgresql://demo:demo_local@127.0.0.1:5434/shop_demo')
      : `postgresql://${encodeURIComponent(String(user))}:${encodeURIComponent(String(password))}@${String(host)}:${Number(port)}/${encodeURIComponent(String(database))}`;
    if (
      !demo &&
      (!/^[a-zA-Z0-9.-]+$/.test(String(host)) ||
        !Number.isInteger(Number(port)) ||
        Number(port) < 1 ||
        Number(port) > 65535 ||
        !database ||
        !user)
    )
      throw new Error('Enter valid connection details.');
    res.json(await exclusive(() => connect(url, schema, demo === true)));
  })
);
app.get(
  '/api/workspace',
  route(async (_req, res) => {
    res.json(
      await exclusive(async () => {
        const { p } = ready(),
          snapshot = await capture(),
          last = await head(p.id),
          commits = await history(p.id);
        return {
          project: p,
          snapshot,
          commits,
          changes: last ? diff(last.snapshot, snapshot) : [],
          baseline: !!last,
          versions: (
            await meta.query(
              'SELECT id,parent_id,message,author,created_at,summary FROM commits WHERE project_id=$1 ORDER BY seq DESC',
              [p.id]
            )
          ).rows,
          branch: activeBranch,
          branches: await branches(p.id),
          branchEnabled: demoWorkspace,
          dirty: last ? hash(last.snapshot) !== hash(snapshot) : true,
        };
      })
    );
  })
);
app.post(
  '/api/commits',
  route(async (req, res) => {
    const message = String(req.body.message ?? '').trim(),
      author = String(req.body.author ?? 'Developer').trim();
    if (!message || message.length > 200 || !author || author.length > 100)
      throw new Error('Enter a commit message (1–200 characters) and author.');
    res.json(
      await exclusive(async () => {
        const { p } = ready();
        const c = await meta.connect();
        try {
          await c.query('BEGIN');
          await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [p.id]);
          const last = (
            await c.query(
              'SELECT c.* FROM commits c JOIN branches b ON b.head_id=c.id WHERE b.project_id=$1 AND b.name=$2',
              [p.id, activeBranch]
            )
          ).rows[0];
          const snapshot = await capture();
          const changes = last ? diff(last.snapshot, snapshot) : [];
          if (last && hash(last.snapshot) === hash(snapshot))
            throw new Error('No changes to commit.');
          const created_at = new Date().toISOString();
          const parent_id = last?.id ?? null;
          const id = hash({
            project: p.id,
            parent_id,
            message,
            author,
            created_at,
            snapshot,
            changes,
          });
          const summary = { INSERT: 0, UPDATE: 0, DELETE: 0, SCHEMA: 0 };
          for (const change of changes) summary[change.kind]++;
          await c.query(
            'INSERT INTO commits(id,project_id,parent_id,message,author,created_at,snapshot,changes,summary) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
            [
              id,
              p.id,
              parent_id,
              message,
              author,
              created_at,
              JSON.stringify(snapshot),
              JSON.stringify(changes),
              JSON.stringify(summary),
            ]
          );
          await c.query('UPDATE branches SET head_id=$1 WHERE project_id=$2 AND name=$3', [
            id,
            p.id,
            activeBranch,
          ]);
          await c.query('COMMIT');
          return { id };
        } catch (e) {
          await c.query('ROLLBACK').catch(() => {});
          throw e;
        } finally {
          c.release();
        }
      })
    );
  })
);
app.get(
  '/api/compare',
  route(async (req, res) => {
    res.json(
      await exclusive(async () => {
        const { p } = ready();
        const r = await meta.query(
          'SELECT id,snapshot FROM commits WHERE project_id=$1 AND id=ANY($2::text[])',
          [p.id, [String(req.query.from), String(req.query.to)]]
        );
        const a = r.rows.find((x) => x.id === req.query.from),
          b = r.rows.find((x) => x.id === req.query.to);
        if (!a || !b) throw new Error('Select two valid commits.');
        return { changes: diff(a.snapshot, b.snapshot) };
      })
    );
  })
);
// Branching uses a physical PostgreSQL template clone only in the disposable demo environment.
app.post(
  '/api/branches',
  route(async (req, res) => {
    res.json(
      await exclusive(async () => {
        const { p, pool } = ready();
        if (!demoWorkspace)
          throw new Error('Branch creation is enabled only for the local sample database.');
        const name = String(req.body.name ?? '').trim();
        if (!/^[a-z][a-z0-9_-]{0,39}$/.test(name) || name === 'main')
          throw new Error(
            'Use 1–40 lowercase letters, digits, hyphens or underscores, starting with a letter.'
          );
        const list = await branches(p.id);
        if (list.some((b) => b.name === name)) throw new Error('Branch already exists.');
        const last = await cleanHead(),
          source = list.find((b) => b.name === activeBranch);
        if (!source) throw new Error('Active branch not found.');
        const dbName = 'dbv_' + hash([p.id, name]).slice(0, 32),
          admin = makePool(databaseUrl('postgres'));
        let cloned = false;
        let candidate: pg.Pool | null = null;
        try {
          // The source must have no other active sessions. PostgreSQL will reject cloning if it does.
          await pool.end();
          target = makePool(databaseUrl(source.database_name));
          await admin.query(
            `CREATE DATABASE ${ident(dbName)} TEMPLATE ${ident(source.database_name)}`
          );
          cloned = true;
          candidate = makePool(databaseUrl(dbName));
          const snapshot = await capture(candidate);
          if (hash(snapshot) !== hash(last.snapshot))
            throw new Error('Source changed during cloning; branch creation cancelled.');
          await meta.query(
            'INSERT INTO branches(project_id,name,database_name,head_id) VALUES($1,$2,$3,$4)',
            [p.id, name, dbName, last.id]
          );
          cloned = false;
          return { name, database: dbName, head: last.id };
        } finally {
          if (candidate) await candidate.end();
          if (cloned)
            await admin
              .query(`DROP DATABASE ${ident(dbName)}`)
              .catch((e) => console.error('Unused clone cleanup failed:', e.message));
          await admin.end();
        }
      })
    );
  })
);
app.post(
  '/api/branches/switch',
  route(async (req, res) => {
    res.json(
      await exclusive(async () => {
        const { p, pool } = ready();
        if (!demoWorkspace)
          throw new Error('Branch switching is enabled only for the local sample database.');
        const name = String(req.body.name ?? '');
        if (name === activeBranch) return { branch: name };
        await cleanHead();
        const branch = (await branches(p.id)).find((b) => b.name === name);
        if (!branch) throw new Error('Branch does not exist.');
        const candidate = makePool(databaseUrl(branch.database_name));
        try {
          await capture(candidate);
        } catch (e) {
          await candidate.end();
          throw e;
        }
        target = candidate;
        activeBranch = name;
        await pool.end();
        return { branch: name, database: branch.database_name };
      })
    );
  })
);
app.get(
  '/api/versions',
  route(async (_req, res) => {
    const { p } = ready();
    const r = await meta.query(
      'SELECT id,parent_id,message,author,created_at,summary FROM commits WHERE project_id=$1 ORDER BY seq DESC',
      [p.id]
    );
    res.json(r.rows);
  })
);
app.get(
  '/api/integrity',
  route(async (_req, res) => {
    res.json(
      await exclusive(async () => {
        const { p } = ready();
        const rows = (
          await meta.query('SELECT * FROM commits WHERE project_id=$1 ORDER BY seq', [p.id])
        ).rows;
        const seen = new Set<string>();
        const failures: string[] = [];
        for (const c of rows) {
          if (!verifyCommit(c) || (c.parent_id !== null && !seen.has(c.parent_id)))
            failures.push(c.id);
          seen.add(c.id);
        }
        for (const b of await branches(p.id)) {
          if (b.head_id && !seen.has(b.head_id)) failures.push('Branch: ' + b.name);
        }
        return { checked: rows.length, valid: failures.length === 0, failures };
      })
    );
  })
);
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err.message);
  res.status(400).json({ error: err.message });
});
async function start() {
  await meta.query(
    `CREATE TABLE IF NOT EXISTS commits(seq bigserial PRIMARY KEY,id text UNIQUE NOT NULL,project_id text NOT NULL,parent_id text REFERENCES commits(id),message text NOT NULL,author text NOT NULL,created_at timestamptz NOT NULL,snapshot jsonb NOT NULL,changes jsonb NOT NULL,summary jsonb NOT NULL);CREATE INDEX IF NOT EXISTS commits_project_seq ON commits(project_id,seq DESC);CREATE TABLE IF NOT EXISTS branches(project_id text NOT NULL,name text NOT NULL,database_name text NOT NULL,head_id text REFERENCES commits(id),created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(project_id,name));`
  );
  app.listen(Number(process.env.PORT ?? 4000), '127.0.0.1', () =>
    console.log('DBVerse API on http://127.0.0.1:4000')
  );
}
start().catch((e) => {
  console.error('Start PostgreSQL first:', e.message);
  process.exit(1);
});
