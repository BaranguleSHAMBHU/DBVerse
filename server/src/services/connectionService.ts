import { AsyncLocalStorage } from 'node:async_hooks';
import { readFile } from 'node:fs/promises';
import type pg from 'pg';
import { config, createTargetPool, metadataPool, quoteIdentifier } from '../database/database.js';
import { hash } from '../engine.js';
import { listBranches } from '../repositories/metadataRepository.js';
import { HttpError, type Account } from './authService.js';

export interface Project {
  id: string;
  name: string;
  host: string;
  schema: string;
}
interface WorkspaceState {
  user: Account;
  target: pg.Pool | null;
  project: Project | null;
  activeBranch: string;
  rootUrl: string;
  demoWorkspace: boolean;
}
interface OwnedWorkspace {
  project_id: string;
  database_name: string;
  active_branch: string;
}
const context = new AsyncLocalStorage<WorkspaceState>();
const activeRequests = new Set<string>();
function state() {
  const current = context.getStore();
  if (!current) throw new Error('No authenticated workspace context.');
  return current;
}
// Keep the original services' interface while removing process-global workspace state.
export const workspaceState = new Proxy({} as WorkspaceState, {
  get(_target, key) {
    return Reflect.get(state(), key);
  },
  set(_target, key, value) {
    return Reflect.set(state(), key, value);
  },
});
export function currentAccount() {
  return state().user;
}
export async function exclusive<T>(operation: () => Promise<T>): Promise<T> {
  return operation();
}
export function requireWorkspace() {
  const { target, project } = state();
  if (!target || !project) throw new HttpError(409, 'Connect your sample database first.');
  return { pool: target, project };
}
function databaseUrl(name: string) {
  const url = new URL(config.demoUrl);
  url.pathname = '/' + encodeURIComponent(name);
  return url.toString();
}
export function branchDatabaseUrl(name: string) {
  return databaseUrl(name);
}
async function ownedWorkspace(userId: string) {
  const result = await metadataPool.query<OwnedWorkspace>(
    'SELECT project_id,database_name,active_branch FROM dbverse_user_workspaces WHERE user_id=$1',
    [userId]
  );
  return result.rows[0];
}
async function attach(record: OwnedWorkspace) {
  const current = state();
  const branches = await listBranches(record.project_id);
  const branch = branches.find((entry) => entry.name === record.active_branch);
  if (!branch) throw new Error('Workspace branch metadata is missing.');
  const previous = current.target;
  current.project = {
    id: record.project_id,
    name: record.database_name,
    host: new URL(config.demoUrl).hostname,
    schema: 'public',
  };
  current.rootUrl = databaseUrl(record.database_name);
  current.activeBranch = record.active_branch;
  current.demoWorkspace = true;
  current.target = createTargetPool(databaseUrl(branch.database_name));
  if (previous) await previous.end();
}

// Each authenticated request gets its own state and pool. Serialize operations per account.
// Single Node process only: do not deploy multiple API replicas in this release.
export async function withWorkspace<T>(user: Account, operation: () => Promise<T>): Promise<T> {
  if (activeRequests.has(user.id) || activeRequests.size >= 6)
    throw new HttpError(429, 'Workspace busy. Try again shortly.');
  activeRequests.add(user.id);
  const current: WorkspaceState = {
    user,
    target: null,
    project: null,
    activeBranch: 'main',
    rootUrl: '',
    demoWorkspace: false,
  };
  try {
    return await context.run(current, async () => {
      const record = await ownedWorkspace(user.id);
      if (record) await attach(record);
      const result = await operation();
      if (current.project && current.activeBranch !== (record?.active_branch ?? 'main')) {
        await metadataPool.query(
          'UPDATE dbverse_user_workspaces SET active_branch=$1 WHERE user_id=$2 AND project_id=$3',
          [current.activeBranch, user.id, current.project.id]
        );
      }
      return result;
    });
  } finally {
    try {
      if (current.target) await current.target.end();
    } finally {
      activeRequests.delete(user.id);
    }
  }
}

export async function connectDatabase(input: { demo?: unknown }) {
  if (input?.demo !== true)
    throw new HttpError(
      403,
      'Only private, provisioned sample databases are supported in this release.'
    );
  const current = state();
  const existing = await ownedWorkspace(current.user.id);
  if (existing) {
    if (!current.target) await attach(existing);
    return current.project;
  }
  const database = 'dbu_' + current.user.id.replaceAll('-', '');
  const projectId = hash(['account-workspace-v1', current.user.id]);
  // Seed a fresh database, never clone the shared shop_demo or another user's data.
  const seed = await readFile(new URL('../../../db/seed.sql', import.meta.url), 'utf8');
  const admin = createTargetPool(databaseUrl('postgres'));
  let created = false;
  let published = false;
  let pool: pg.Pool | null = null;
  try {
    await admin.query(`CREATE DATABASE ${quoteIdentifier(database)} TEMPLATE template0`);
    created = true;
    pool = createTargetPool(databaseUrl(database));
    await pool.query(seed);
    await pool.end();
    pool = null;
    const client = await metadataPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        "INSERT INTO branches(project_id,name,database_name) VALUES($1,'main',$2)",
        [projectId, database]
      );
      await client.query(
        'INSERT INTO dbverse_user_workspaces(user_id,project_id,database_name) VALUES($1,$2,$3)',
        [current.user.id, projectId, database]
      );
      await client.query('COMMIT');
      published = true;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
    await attach({ project_id: projectId, database_name: database, active_branch: 'main' });
    return current.project;
  } finally {
    if (pool) await pool.end();
    if (created && !published)
      await admin
        .query(`DROP DATABASE ${quoteIdentifier(database)}`)
        .catch(() => console.error('Unpublished sample database requires cleanup.'));
    await admin.end();
  }
}
