import type pg from 'pg';
import { config, createTargetPool } from '../database/database.js';
import { hash } from '../engine.js';
import { ensureMainBranch } from '../repositories/metadataRepository.js';

export interface Project {
  id: string;
  name: string;
  host: string;
  schema: string;
}

// Phase 2 supports a single local workspace. Request-level isolation is future work.
export const workspaceState: {
  target: pg.Pool | null;
  project: Project | null;
  activeBranch: string;
  rootUrl: string;
  demoWorkspace: boolean;
} = {
  target: null,
  project: null,
  activeBranch: 'main',
  rootUrl: '',
  demoWorkspace: false,
};

let busy = false;

export async function exclusive<T>(operation: () => Promise<T>): Promise<T> {
  if (busy) throw new Error('Another workspace operation is running. Try again.');
  busy = true;
  try {
    return await operation();
  } finally {
    busy = false;
  }
}

export function requireWorkspace() {
  const { target, project } = workspaceState;
  if (!target || !project) throw new Error('Connect a database first.');
  return { pool: target, project };
}

export function branchDatabaseUrl(name: string): string {
  const url = new URL(workspaceState.rootUrl);
  url.pathname = '/' + encodeURIComponent(name);
  return url.toString();
}

interface ConnectionInput {
  host?: unknown;
  port?: unknown;
  database?: unknown;
  user?: unknown;
  password?: unknown;
  schema?: string;
  demo?: boolean;
}

export async function connectDatabase(input: ConnectionInput): Promise<Project> {
  const { host, port, database, user, password, schema = 'public', demo } = input;
  const portNumber = Number(port);
  if (
    !demo &&
    (!/^[a-zA-Z0-9.-]+$/.test(String(host)) ||
      !Number.isInteger(portNumber) ||
      portNumber < 1 ||
      portNumber > 65535 ||
      !database ||
      !user)
  ) {
    throw new Error('Enter valid connection details.');
  }

  const url = demo
    ? config.demoUrl
    : `postgresql://${encodeURIComponent(String(user))}:${encodeURIComponent(String(password))}@${String(host)}:${portNumber}/${encodeURIComponent(String(database))}`;
  const parsed = new URL(url);
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('Use a PostgreSQL connection.');
  }
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schema)) {
    throw new Error('Invalid schema name.');
  }

  const candidate = createTargetPool(url);
  let project: Project;
  try {
    const result = await candidate.query<{ name: string; valid: boolean }>(
      `SELECT current_database() AS name,
       EXISTS (SELECT 1 FROM pg_namespace WHERE nspname=$1) AS valid`,
      [schema]
    );
    const databaseInfo = result.rows[0];
    if (!databaseInfo.valid) throw new Error('Schema does not exist');
    project = {
      id: hash([parsed.hostname, parsed.port || '5432', databaseInfo.name, schema]),
      name: databaseInfo.name,
      host: parsed.hostname,
      schema,
    };
    await ensureMainBranch(project.id, project.name);
  } catch (error) {
    await candidate.end();
    throw error;
  }

  const previous = workspaceState.target;
  workspaceState.target = candidate;
  workspaceState.project = project;
  workspaceState.rootUrl = url;
  workspaceState.activeBranch = 'main';
  workspaceState.demoWorkspace =
    demo === true &&
    ['127.0.0.1', 'localhost'].includes(parsed.hostname) &&
    parsed.port === '5434' &&
    project.name === 'shop_demo' &&
    decodeURIComponent(parsed.username) === 'demo';

  if (previous) await previous.end();
  return project;
}
